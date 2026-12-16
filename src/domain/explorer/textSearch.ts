export const MAX_SEARCH_MATCHES = 10_000;

export interface TextMatch {
  start: number;
  end: number;
  /** 0-based line index */
  line: number;
  /** 0-based column index */
  column: number;
}

export interface TextSearchResult {
  matches: TextMatch[];
  truncated: boolean;
}

export interface HighlightSegment {
  text: string;
  matchIndex: number | null;
}

export function findTextMatches(
  content: string,
  query: string,
  caseSensitive: boolean,
  maxMatches = MAX_SEARCH_MATCHES,
): TextSearchResult {
  if (!query || !content) {
    return { matches: [], truncated: false };
  }

  const haystack = caseSensitive ? content : content.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const needleLen = needle.length;
  if (needleLen === 0) {
    return { matches: [], truncated: false };
  }

  const matches: TextMatch[] = [];
  let truncated = false;
  let searchFrom = 0;
  let line = 0;
  let lineStart = 0;
  let scanIdx = 0;

  while (searchFrom <= haystack.length - needleLen) {
    const found = haystack.indexOf(needle, searchFrom);
    if (found < 0) {
      break;
    }

    if (matches.length >= maxMatches) {
      truncated = true;
      break;
    }

    while (scanIdx < found) {
      if (content.charCodeAt(scanIdx) === 10) {
        line += 1;
        lineStart = scanIdx + 1;
      }
      scanIdx += 1;
    }

    matches.push({
      start: found,
      end: found + needleLen,
      line,
      column: found - lineStart,
    });
    searchFrom = found + needleLen;
  }

  return { matches, truncated };
}

export function stepMatchIndex(currentIndex: number, total: number, delta: 1 | -1): number {
  if (total <= 0) {
    return -1;
  }
  if (currentIndex < 0 || currentIndex >= total) {
    return delta > 0 ? 0 : total - 1;
  }
  return (currentIndex + delta + total) % total;
}

export function splitTextWithSearchHighlights(
  text: string,
  query: string,
  caseSensitive: boolean,
  counter: { count: number },
  maxMatches = MAX_SEARCH_MATCHES,
): HighlightSegment[] {
  if (!query || !text || counter.count >= maxMatches) {
    return [{ text, matchIndex: null }];
  }

  const haystack = caseSensitive ? text : text.toLowerCase();
  const needle = caseSensitive ? query : query.toLowerCase();
  const needleLen = needle.length;
  if (needleLen === 0) {
    return [{ text, matchIndex: null }];
  }

  const segments: HighlightSegment[] = [];
  let pos = 0;
  while (pos <= haystack.length - needleLen && counter.count < maxMatches) {
    const found = haystack.indexOf(needle, pos);
    if (found < 0) {
      break;
    }
    if (found > pos) {
      segments.push({ text: text.slice(pos, found), matchIndex: null });
    }
    segments.push({
      text: text.slice(found, found + needleLen),
      matchIndex: counter.count,
    });
    counter.count += 1;
    pos = found + needleLen;
  }

  if (pos < text.length) {
    segments.push({ text: text.slice(pos), matchIndex: null });
  }
  return segments.length > 0 ? segments : [{ text, matchIndex: null }];
}
