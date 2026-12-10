import { describe, expect, it } from 'vitest';
import { applyAutoIndentNewline, applyShiftTabOutdent, applyTabIndent } from './textIndent';

describe('explorer textIndent domain', () => {
  it('inserts a literal tab at caret or replaces single-line selection', () => {
    const res1 = applyTabIndent('hello world', 5, 5);
    expect(res1.text).toBe('hello\t world');
    expect(res1.selectionStart).toBe(6);
    expect(res1.selectionEnd).toBe(6);

    const res2 = applyTabIndent('hello world', 0, 5);
    expect(res2.text).toBe('\t world');
    expect(res2.selectionStart).toBe(1);
    expect(res2.selectionEnd).toBe(1);
  });

  it('indents all touched lines with literal tabs on multi-line selection', () => {
    const input = 'alpha\nbeta\ngamma';
    const res = applyTabIndent(input, 2, 12);
    expect(res.text).toBe('\talpha\n\tbeta\n\tgamma');
    expect(res.selectionStart).toBe(3);
    expect(res.selectionEnd).toBe(15);
  });

  it('excludes trailing empty line when selection ends right after newline', () => {
    const input = 'line1\nline2\nline3';
    const res = applyTabIndent(input, 0, 12); // "line1\nline2\n"
    expect(res.text).toBe('\tline1\n\tline2\nline3');
    expect(res.selectionStart).toBe(1);
    expect(res.selectionEnd).toBe(14);
  });

  it('outdents a leading tab or up to 4 spaces on Shift+Tab', () => {
    const resTab = applyShiftTabOutdent('\t\titem', 2, 2);
    expect(resTab?.text).toBe('\titem');
    expect(resTab?.selectionStart).toBe(1);
    expect(resTab?.selectionEnd).toBe(1);

    const resSpaces = applyShiftTabOutdent('    item', 5, 5);
    expect(resSpaces?.text).toBe('item');
    expect(resSpaces?.selectionStart).toBe(1);
    expect(resSpaces?.selectionEnd).toBe(1);

    expect(applyShiftTabOutdent('plain', 2, 2)).toBeNull();
  });

  it('outdents multi-line selections and adjusts selection bounds', () => {
    const input = '\tfirst\n  second\nthird';
    const res = applyShiftTabOutdent(input, 1, 18);
    expect(res?.text).toBe('first\nsecond\nthird');
    expect(res?.selectionStart).toBe(0);
    expect(res?.selectionEnd).toBe(15);
  });

  it('auto-indents newlines preserving leading tabs/spaces up to caret', () => {
    const res1 = applyAutoIndentNewline('\t\t- item', 8, 8);
    expect(res1?.text).toBe('\t\t- item\n\t\t');
    expect(res1?.selectionStart).toBe(11);
    expect(res1?.selectionEnd).toBe(11);

    // Caret in the middle of leading tabs only duplicates the tabs before caret
    const res2 = applyAutoIndentNewline('\t\titem', 1, 1);
    expect(res2?.text).toBe('\t\n\t\titem');
    expect(res2?.selectionStart).toBe(3);

    // Unindented line returns null to allow native Enter
    expect(applyAutoIndentNewline('plain line', 5, 5)).toBeNull();
  });
});
