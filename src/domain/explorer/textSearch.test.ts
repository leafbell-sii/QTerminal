import { describe, expect, it } from 'vitest';
import {
  findTextMatches,
  splitTextWithSearchHighlights,
  stepMatchIndex,
} from './textSearch';

describe('textSearch', () => {
  it('finds case-insensitive and case-sensitive matches with accurate line and column', () => {
    const sample = 'Hello world\nhello 한글 테스트\nHELLO again';
    const insensitive = findTextMatches(sample, 'hello', false);
    expect(insensitive.truncated).toBe(false);
    expect(insensitive.matches).toEqual([
      { start: 0, end: 5, line: 0, column: 0 },
      { start: 12, end: 17, line: 1, column: 0 },
      { start: 25, end: 30, line: 2, column: 0 },
    ]);

    const sensitive = findTextMatches(sample, 'hello', true);
    expect(sensitive.matches).toEqual([{ start: 12, end: 17, line: 1, column: 0 }]);

    const korean = findTextMatches(sample, '한글', false);
    expect(korean.matches).toEqual([{ start: 18, end: 20, line: 1, column: 6 }]);
  });

  it('caps matches and marks truncated when exceeding maxMatches', () => {
    const res = findTextMatches('aaaaaa', 'a', true, 3);
    expect(res.matches).toHaveLength(3);
    expect(res.truncated).toBe(true);
  });

  it('steps match index with wrap-around', () => {
    expect(stepMatchIndex(0, 3, 1)).toBe(1);
    expect(stepMatchIndex(2, 3, 1)).toBe(0);
    expect(stepMatchIndex(0, 3, -1)).toBe(2);
    expect(stepMatchIndex(-1, 3, 1)).toBe(0);
    expect(stepMatchIndex(-1, 3, -1)).toBe(2);
    expect(stepMatchIndex(0, 0, 1)).toBe(-1);
  });

  it('splits text into highlight segments with monotonic match indices', () => {
    const counter = { count: 2 };
    const segments = splitTextWithSearchHighlights('alpha Beta alpha', 'alpha', false, counter);
    expect(segments).toEqual([
      { text: 'alpha', matchIndex: 2 },
      { text: ' Beta ', matchIndex: null },
      { text: 'alpha', matchIndex: 3 },
    ]);
    expect(counter.count).toBe(4);
  });
});
