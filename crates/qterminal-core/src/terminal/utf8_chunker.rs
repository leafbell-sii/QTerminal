/// Splits arbitrary byte chunks from a PTY stream without cutting multi-byte
/// UTF-8 sequences in half. Up to 3 trailing incomplete UTF-8 bytes are buffered
/// until the next chunk arrives (or flushed on EOF).
#[derive(Debug, Default)]
pub struct Utf8ChunkBuffer {
    pending: Vec<u8>,
}

impl Utf8ChunkBuffer {
    pub fn new() -> Self {
        Self {
            pending: Vec::with_capacity(4),
        }
    }

    /// Appends `incoming` bytes and returns the longest prefix that does not end
    /// with an incomplete multi-byte UTF-8 sequence.
    pub fn push(&mut self, incoming: &[u8]) -> Vec<u8> {
        if incoming.is_empty() && self.pending.is_empty() {
            return Vec::new();
        }

        let mut combined = Vec::with_capacity(self.pending.len() + incoming.len());
        combined.extend_from_slice(&self.pending);
        combined.extend_from_slice(incoming);
        self.pending.clear();

        let incomplete_tail = trailing_incomplete_utf8_len(&combined);
        if incomplete_tail > 0 {
            let split_at = combined.len() - incomplete_tail;
            self.pending.extend_from_slice(&combined[split_at..]);
            combined.truncate(split_at);
        }

        combined
    }

    /// Flushes any remaining buffered bytes (typically called when the PTY closes).
    pub fn flush(&mut self) -> Vec<u8> {
        std::mem::take(&mut self.pending)
    }

    pub fn pending_len(&self) -> usize {
        self.pending.len()
    }
}

/// Returns the number of trailing bytes (0..=3) that form a valid prefix of an
/// incomplete UTF-8 character. Invalid byte sequences are not held back so they
/// can be emitted immediately without stalling the stream.
fn trailing_incomplete_utf8_len(bytes: &[u8]) -> usize {
    let len = bytes.len();
    if len == 0 {
        return 0;
    }

    // Look back at most 3 bytes for a UTF-8 leading byte.
    let max_lookback = len.min(3);
    for tail_len in 1..=max_lookback {
        let start = len - tail_len;
        let first = bytes[start];

        // ASCII byte (0xxxxxxx) is always complete.
        if first < 0x80 {
            return 0;
        }

        // Continuation byte (10xxxxxx): keep scanning backwards for the lead byte.
        if (first & 0b1100_0000) == 0b1000_0000 {
            continue;
        }

        // Lead byte found: verify expected sequence length and continuation bytes.
        let expected_len = if (first & 0b1110_0000) == 0b1100_0000 {
            2
        } else if (first & 0b1111_0000) == 0b1110_0000 {
            3
        } else if (first & 0b1111_1000) == 0b1111_0000 {
            4
        } else {
            // Invalid lead byte (0xF8..=0xFF)
            return 0;
        };

        if tail_len < expected_len
            && bytes[start + 1..]
                .iter()
                .all(|&b| (b & 0b1100_0000) == 0b1000_0000)
        {
            return tail_len;
        }

        return 0;
    }

    0
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn preserves_korean_characters_split_byte_by_byte() {
        let text = "안녕하세요 QTerminal 한글 테스트!";
        let raw = text.as_bytes();
        let mut buf = Utf8ChunkBuffer::new();
        let mut reconstructed = Vec::new();

        for byte in raw {
            let chunk = buf.push(&[*byte]);
            // Every emitted chunk must be valid UTF-8 on its own.
            assert!(std::str::from_utf8(&chunk).is_ok());
            reconstructed.extend_from_slice(&chunk);
        }

        assert_eq!(buf.pending_len(), 0);
        assert_eq!(String::from_utf8(reconstructed).ok().as_deref(), Some(text));
    }

    #[test]
    fn preserves_four_byte_emoji_across_chunk_boundary() {
        let text = "ok 🚀 done";
        let raw = text.as_bytes();
        // Split right in the middle of the 4-byte rocket emoji (starts at index 3).
        let (first_half, second_half) = raw.split_at(5);

        let mut buf = Utf8ChunkBuffer::new();
        let out1 = buf.push(first_half);
        assert_eq!(std::str::from_utf8(&out1).ok(), Some("ok "));
        assert_eq!(buf.pending_len(), 2);

        let out2 = buf.push(second_half);
        assert_eq!(std::str::from_utf8(&out2).ok(), Some("🚀 done"));
        assert_eq!(buf.pending_len(), 0);
    }

    #[test]
    fn preserves_ansi_escape_mixed_with_multibyte_utf8() {
        let text = "\x1b[32m폴더\x1b[0m";
        let raw = text.as_bytes();
        let mut buf = Utf8ChunkBuffer::new();
        let mut out = Vec::new();

        for chunk in raw.chunks(2) {
            let emitted = buf.push(chunk);
            assert!(std::str::from_utf8(&emitted).is_ok());
            out.extend_from_slice(&emitted);
        }

        assert_eq!(String::from_utf8(out).ok().as_deref(), Some(text));
    }

    #[test]
    fn does_not_stall_on_invalid_bytes_and_flushes_incomplete_eof() {
        let mut buf = Utf8ChunkBuffer::new();
        // Lone invalid lead byte 0xFF followed by ASCII 'a'
        let out = buf.push(&[0xFF, b'a']);
        assert_eq!(out, vec![0xFF, b'a']);
        assert_eq!(buf.pending_len(), 0);

        // Incomplete 3-byte UTF-8 sequence at EOF
        let out2 = buf.push(&[0xEC, 0x95]);
        assert!(out2.is_empty());
        assert_eq!(buf.pending_len(), 2);
        assert_eq!(buf.flush(), vec![0xEC, 0x95]);
        assert_eq!(buf.pending_len(), 0);
    }
}
