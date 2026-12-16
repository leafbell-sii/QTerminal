use std::collections::VecDeque;

pub const DEFAULT_RING_BUFFER_BYTES: usize = 256 * 1024;

/// Bounded byte ring buffer for detached PTY sessions.
/// Retains the most recent `capacity` bytes and trims any leading UTF-8
/// continuation bytes when producing a replay snapshot.
#[derive(Debug, Clone)]
pub struct OutputRingBuffer {
    buf: VecDeque<u8>,
    capacity: usize,
}

impl OutputRingBuffer {
    pub fn new(capacity: usize) -> Self {
        let cap = capacity.max(1);
        Self {
            buf: VecDeque::with_capacity(cap.min(64 * 1024)),
            capacity: cap,
        }
    }

    pub fn push(&mut self, data: &[u8]) {
        if data.is_empty() {
            return;
        }
        if data.len() >= self.capacity {
            self.buf.clear();
            self.buf.extend(&data[data.len() - self.capacity..]);
            return;
        }
        let overflow = (self.buf.len() + data.len()).saturating_sub(self.capacity);
        if overflow > 0 {
            self.buf.drain(..overflow);
        }
        self.buf.extend(data);
    }

    pub fn len(&self) -> usize {
        self.buf.len()
    }

    pub fn is_empty(&self) -> bool {
        self.buf.is_empty()
    }

    pub fn clear(&mut self) {
        self.buf.clear();
    }

    /// Returns a contiguous snapshot suitable for replaying to xterm.js,
    /// skipping up to 3 leading UTF-8 continuation bytes if eviction split
    /// a multi-byte character.
    pub fn snapshot_utf8_safe(&self) -> Vec<u8> {
        let mut out = Vec::with_capacity(self.buf.len());
        let (a, b) = self.buf.as_slices();
        out.extend_from_slice(a);
        out.extend_from_slice(b);

        let mut skip = 0usize;
        while skip < out.len() && skip < 3 && (out[skip] & 0b1100_0000) == 0b1000_0000 {
            skip += 1;
        }
        if skip > 0 {
            out.drain(..skip);
        }
        out
    }
}

impl Default for OutputRingBuffer {
    fn default() -> Self {
        Self::new(DEFAULT_RING_BUFFER_BYTES)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn evicts_oldest_bytes_when_exceeding_capacity() {
        let mut ring = OutputRingBuffer::new(8);
        ring.push(b"abcdef");
        ring.push(b"ghij");
        assert_eq!(ring.snapshot_utf8_safe(), b"cdefghij");
    }

    #[test]
    fn trims_split_utf8_continuation_bytes_at_front() {
        // "한글" = [0xED, 0x95, 0x9C, 0xEA, 0xB8, 0x80] (6 bytes)
        let mut ring = OutputRingBuffer::new(5);
        ring.push("한글".as_bytes());
        // Evicted first byte 0xED -> remaining starts with [0x95, 0x9C, 0xEA, 0xB8, 0x80]
        // Leading continuation bytes 0x95, 0x9C must be skipped so valid "글" remains.
        let snap = ring.snapshot_utf8_safe();
        assert_eq!(std::str::from_utf8(&snap).unwrap(), "글");
    }

    #[test]
    fn handles_single_push_larger_than_capacity() {
        let mut ring = OutputRingBuffer::new(4);
        ring.push(b"0123456789");
        assert_eq!(ring.snapshot_utf8_safe(), b"6789");
    }
}
