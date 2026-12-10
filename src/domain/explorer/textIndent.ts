export interface TextEditResult {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  /** Range in the original string to replace (used to preserve native Undo stack). */
  replaceStart: number;
  replaceEnd: number;
  replacement: string;
}

/**
 * Applies Tab indentation to a textarea value:
 * - Caret or single-line selection: inserts a literal '\t'.
 * - Multi-line selection (contains '\n'): prefixes every selected line with '\t'
 *   and preserves the selection across those lines.
 */
export function applyTabIndent(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult {
  const hasSelection = selectionEnd > selectionStart;
  const selectedText = value.slice(selectionStart, selectionEnd);

  if (!hasSelection || !selectedText.includes('\n')) {
    const replacement = '\t';
    const text = `${value.slice(0, selectionStart)}${replacement}${value.slice(selectionEnd)}`;
    const nextPos = selectionStart + 1;
    return {
      text,
      selectionStart: nextPos,
      selectionEnd: nextPos,
      replaceStart: selectionStart,
      replaceEnd: selectionEnd,
      replacement,
    };
  }

  // If selection ends right after a newline, exclude the trailing empty line.
  const effectiveEnd =
    selectionEnd > selectionStart && value[selectionEnd - 1] === '\n'
      ? selectionEnd - 1
      : selectionEnd;
  const blockStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
  const nextNewline = value.indexOf('\n', effectiveEnd);
  const blockEnd = nextNewline === -1 ? value.length : nextNewline;

  const lines = value.slice(blockStart, blockEnd).split('\n');
  const replacement = lines.map((line) => `\t${line}`).join('\n');
  const text = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`;

  return {
    text,
    selectionStart: selectionStart + 1,
    selectionEnd: selectionEnd + lines.length,
    replaceStart: blockStart,
    replaceEnd: blockEnd,
    replacement,
  };
}

/**
 * Applies Shift+Tab outdentation to the current line or every line touched by the selection.
 * Removes one leading '\t', or up to `tabSize` leading spaces when no leading '\t' is present.
 * Returns null if no line had removable leading whitespace.
 */
export function applyShiftTabOutdent(
  value: string,
  selectionStart: number,
  selectionEnd: number,
  tabSize = 4,
): TextEditResult | null {
  const effectiveEnd =
    selectionEnd > selectionStart && value[selectionEnd - 1] === '\n'
      ? selectionEnd - 1
      : selectionEnd;
  const blockStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
  const nextNewline = value.indexOf('\n', effectiveEnd);
  const blockEnd = nextNewline === -1 ? value.length : nextNewline;

  const lines = value.slice(blockStart, blockEnd).split('\n');
  let totalRemoved = 0;
  let firstLineRemoved = 0;

  const outdentedLines = lines.map((line, idx) => {
    let removed = 0;
    if (line.startsWith('\t')) {
      removed = 1;
    } else {
      while (removed < tabSize && line[removed] === ' ') {
        removed += 1;
      }
    }
    if (idx === 0) {
      firstLineRemoved = removed;
    }
    totalRemoved += removed;
    return line.slice(removed);
  });

  if (totalRemoved === 0) {
    return null;
  }

  const replacement = outdentedLines.join('\n');
  const text = `${value.slice(0, blockStart)}${replacement}${value.slice(blockEnd)}`;

  const nextStart = Math.max(blockStart, selectionStart - firstLineRemoved);
  const nextEnd =
    selectionStart === selectionEnd
      ? nextStart
      : Math.max(nextStart, selectionEnd - totalRemoved);

  return {
    text,
    selectionStart: nextStart,
    selectionEnd: nextEnd,
    replaceStart: blockStart,
    replaceEnd: blockEnd,
    replacement,
  };
}

/**
 * Inserts a newline preserving the leading tab/space indentation of the current line
 * up to the caret position. Returns null when the current line has no leading indentation
 * (allowing native browser Enter handling without interference).
 */
export function applyAutoIndentNewline(
  value: string,
  selectionStart: number,
  selectionEnd: number,
): TextEditResult | null {
  const lineStart = value.lastIndexOf('\n', selectionStart - 1) + 1;
  const beforeCaret = value.slice(lineStart, selectionStart);
  const indentMatch = /^[ \t]+/.exec(beforeCaret);
  if (!indentMatch) {
    return null;
  }

  const indent = indentMatch[0];
  const replacement = `\n${indent}`;
  const text = `${value.slice(0, selectionStart)}${replacement}${value.slice(selectionEnd)}`;
  const nextPos = selectionStart + replacement.length;

  return {
    text,
    selectionStart: nextPos,
    selectionEnd: nextPos,
    replaceStart: selectionStart,
    replaceEnd: selectionEnd,
    replacement,
  };
}
