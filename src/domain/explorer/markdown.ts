export type MarkdownInline =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: MarkdownInline[] }
  | { type: 'em'; children: MarkdownInline[] }
  | { type: 'del'; children: MarkdownInline[] }
  | { type: 'link'; text: string; href: string }
  | { type: 'image'; alt: string; src: string };

export type MarkdownTableAlign = 'left' | 'center' | 'right' | null;

export interface MarkdownListItem {
  checked: boolean | null;
  children: MarkdownInline[];
  subLists: MarkdownListBlock[];
}

export interface MarkdownListBlock {
  type: 'list';
  ordered: boolean;
  start?: number;
  items: MarkdownListItem[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInline[] }
  | { type: 'paragraph'; children: MarkdownInline[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'blockquote'; lines: MarkdownInline[][] }
  | MarkdownListBlock
  | {
      type: 'table';
      headers: MarkdownInline[][];
      alignments: MarkdownTableAlign[];
      rows: MarkdownInline[][][];
    }
  | { type: 'hr' };

function isSafeHref(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

function pushText(nodes: MarkdownInline[], value: string): void {
  if (!value) return;
  const last = nodes[nodes.length - 1];
  if (last && last.type === 'text') {
    last.value += value;
  } else {
    nodes.push({ type: 'text', value });
  }
}

export function parseInlineMarkdown(input: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  const tokenRe =
    /(\\([\\`*_{}[\]()#+\-.!|~])|`[^`\n]+`|!\[([^\]\n]*)\]\(([^)\n]+)\)|\[([^\]\n]+)\]\(([^)\n]+)\)|\*\*[^*\n]+\*\*|(?<!\w)__[^_\n]+__(?!\w)|~~[^~\n]+~~|\*[^*\n]+\*|(?<!\w)_[^_\n]+_(?!\w))/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null = tokenRe.exec(input);
  while (match !== null) {
    if (match.index > lastIdx) {
      pushText(nodes, input.slice(lastIdx, match.index));
    }
    const token = match[0];
    if (match[2] !== undefined) {
      pushText(nodes, match[2]);
    } else if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push({ type: 'code', value: token.slice(1, -1) });
    } else if (match[3] !== undefined && match[4] !== undefined) {
      if (isSafeHref(match[4])) {
        nodes.push({ type: 'image', alt: match[3], src: match[4].trim() });
      } else {
        pushText(nodes, match[3]);
      }
    } else if (match[5] !== undefined && match[6] !== undefined) {
      if (isSafeHref(match[6])) {
        nodes.push({ type: 'link', text: match[5], href: match[6].trim() });
      } else {
        pushText(nodes, match[5]);
      }
    } else if (
      (token.startsWith('**') && token.endsWith('**')) ||
      (token.startsWith('__') && token.endsWith('__'))
    ) {
      nodes.push({ type: 'strong', children: parseInlineMarkdown(token.slice(2, -2)) });
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push({ type: 'del', children: parseInlineMarkdown(token.slice(2, -2)) });
    } else if (
      (token.startsWith('*') && token.endsWith('*')) ||
      (token.startsWith('_') && token.endsWith('_'))
    ) {
      nodes.push({ type: 'em', children: parseInlineMarkdown(token.slice(1, -1)) });
    }
    lastIdx = match.index + token.length;
    match = tokenRe.exec(input);
  }
  if (lastIdx < input.length) {
    pushText(nodes, input.slice(lastIdx));
  }
  return nodes;
}

function splitTableRow(line: string): string[] {
  let trimmed = line.trim();
  if (trimmed.startsWith('|')) {
    trimmed = trimmed.slice(1);
  }
  if (trimmed.endsWith('|') && !trimmed.endsWith('\\|')) {
    trimmed = trimmed.slice(0, -1);
  }

  const cells: string[] = [];
  let current = '';
  for (let i = 0; i < trimmed.length; i += 1) {
    const ch = trimmed[i];
    if (ch === '\\' && trimmed[i + 1] === '|') {
      current += '|';
      i += 1;
    } else if (ch === '|') {
      cells.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  cells.push(current.trim());
  return cells;
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
}

function parseTableAlignments(line: string): MarkdownTableAlign[] {
  return splitTableRow(line).map((cell) => {
    const left = cell.startsWith(':');
    const right = cell.endsWith(':');
    if (left && right) return 'center';
    if (right) return 'right';
    if (left) return 'left';
    return null;
  });
}

const TAB_STOP_WIDTH = 4;

function measureIndentWidth(line: string): number {
  let width = 0;
  for (let i = 0; i < line.length; i += 1) {
    const ch = line[i];
    if (ch === ' ') {
      width += 1;
    } else if (ch === '\t') {
      width += TAB_STOP_WIDTH - (width % TAB_STOP_WIDTH);
    } else {
      break;
    }
  }
  return width;
}

interface ParsedListLine {
  indent: number;
  ordered: boolean;
  start: number;
  item: MarkdownListItem;
}

function matchListLine(line: string): ParsedListLine | null {
  const indent = measureIndentWidth(line);
  const stripped = line.replace(/^[ \t]+/, '');

  const ulMatch = /^[-*+][ \t](.*)$/.exec(stripped);
  if (ulMatch && ulMatch[1] !== undefined) {
    const rawItem = ulMatch[1];
    const taskMatch = /^\[([ xX])\](?:[ \t](.*)|$)$/.exec(rawItem);
    if (taskMatch && taskMatch[1] !== undefined) {
      return {
        indent,
        ordered: false,
        start: 1,
        item: {
          checked: taskMatch[1].toLowerCase() === 'x',
          children: parseInlineMarkdown(taskMatch[2] ?? ''),
          subLists: [],
        },
      };
    }
    return {
      indent,
      ordered: false,
      start: 1,
      item: {
        checked: null,
        children: parseInlineMarkdown(rawItem),
        subLists: [],
      },
    };
  }

  const olMatch = /^(\d+)\.[ \t](.*)$/.exec(stripped);
  if (olMatch && olMatch[1] !== undefined && olMatch[2] !== undefined) {
    return {
      indent,
      ordered: true,
      start: Number.parseInt(olMatch[1], 10) || 1,
      item: {
        checked: null,
        children: parseInlineMarkdown(olMatch[2]),
        subLists: [],
      },
    };
  }

  return null;
}

function parseListBlock(
  lines: readonly string[],
  startIndex: number,
  first: ParsedListLine,
): { block: MarkdownListBlock; nextIndex: number } {
  const rootBlock: MarkdownListBlock = {
    type: 'list',
    ordered: first.ordered,
    ...(first.ordered && first.start !== 1 ? { start: first.start } : {}),
    items: [first.item],
  };

  const stack: Array<{ indent: number; block: MarkdownListBlock }> = [
    { indent: first.indent, block: rootBlock },
  ];

  let i = startIndex + 1;
  while (i < lines.length) {
    const matched = matchListLine(lines[i] ?? '');
    if (!matched) {
      break;
    }

    while (stack.length > 1 && (stack[stack.length - 1]?.indent ?? 0) > matched.indent) {
      stack.pop();
    }

    const top = stack[stack.length - 1]!;
    if (matched.indent > top.indent) {
      const parentItem = top.block.items[top.block.items.length - 1];
      if (!parentItem) {
        break;
      }
      const childBlock: MarkdownListBlock = {
        type: 'list',
        ordered: matched.ordered,
        ...(matched.ordered && matched.start !== 1 ? { start: matched.start } : {}),
        items: [matched.item],
      };
      parentItem.subLists.push(childBlock);
      stack.push({ indent: matched.indent, block: childBlock });
    } else if (top.block.ordered !== matched.ordered) {
      if (stack.length === 1) {
        break;
      }
      stack.pop();
      const parentTop = stack[stack.length - 1]!;
      const parentItem = parentTop.block.items[parentTop.block.items.length - 1];
      if (!parentItem) {
        break;
      }
      const siblingBlock: MarkdownListBlock = {
        type: 'list',
        ordered: matched.ordered,
        ...(matched.ordered && matched.start !== 1 ? { start: matched.start } : {}),
        items: [matched.item],
      };
      parentItem.subLists.push(siblingBlock);
      stack.push({ indent: matched.indent, block: siblingBlock });
    } else {
      top.block.items.push(matched.item);
    }

    i += 1;
  }

  return { block: rootBlock, nextIndex: i };
}

/**
 * Pure, zero-dependency, XSS-safe Markdown-to-AST parser.
 * Never produces raw HTML; consumers render structured React nodes directly.
 */
export function parseMarkdown(source: string): MarkdownBlock[] {
  const lines = source.replace(/\r\n/g, '\n').split('\n');
  const blocks: MarkdownBlock[] = [];
  let i = 0;

  while (i < lines.length) {
    const line = lines[i] ?? '';
    const trimmed = line.trim();

    if (!trimmed) {
      i += 1;
      continue;
    }

    // Fenced code block (supports ``` / ````+ / ~~~ fences)
    const fenceMatch = /^(`{3,}|~{3,})([^\s`~]*)/.exec(trimmed);
    if (fenceMatch && fenceMatch[1]) {
      const fenceMarker = fenceMatch[1];
      const fenceChar = fenceMarker[0]!;
      const fenceLen = fenceMarker.length;
      const closeFenceRe = new RegExp(`^${fenceChar}{${fenceLen},}$`);
      const language = fenceMatch[2] ?? '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !closeFenceRe.test((lines[i] ?? '').trim())) {
        codeLines.push(lines[i] ?? '');
        i += 1;
      }
      if (i < lines.length) i += 1;
      blocks.push({ type: 'code', language, code: codeLines.join('\n') });
      continue;
    }

    // Horizontal rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      blocks.push({ type: 'hr' });
      i += 1;
      continue;
    }

    // Heading
    const headingMatch = /^(#{1,6})[ \t]+(.+)$/.exec(trimmed);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: 'heading', level, children: parseInlineMarkdown(headingMatch[2]) });
      i += 1;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const headers = splitTableRow(line).map((cell) => parseInlineMarkdown(cell));
      const alignments = parseTableAlignments(lines[i + 1] ?? '');
      i += 2;
      const rows: MarkdownInline[][][] = [];
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim()) {
        rows.push(splitTableRow(lines[i] ?? '').map((cell) => parseInlineMarkdown(cell)));
        i += 1;
      }
      blocks.push({ type: 'table', headers, alignments, rows });
      continue;
    }

    // Blockquote (preserve tabs after `>` marker)
    if (trimmed.startsWith('>')) {
      const quoteLines: MarkdownInline[][] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        const rawQuote = (lines[i] ?? '').replace(/^[ \t]*> ?/, '');
        quoteLines.push(parseInlineMarkdown(rawQuote));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered, task, or ordered list (with nested tab/space indentation)
    const listMatch = matchListLine(line);
    if (listMatch) {
      const parsed = parseListBlock(lines, i, listMatch);
      blocks.push(parsed.block);
      i = parsed.nextIndex;
      continue;
    }

    // Paragraph (accumulate consecutive plain lines, preserving line breaks & tab indentation)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const rawCur = lines[i] ?? '';
      const cur = rawCur.trim();
      if (
        !cur ||
        /^(`{3,}|~{3,})/.test(cur) ||
        /^(#{1,6})[ \t]+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        cur.startsWith('>') ||
        matchListLine(rawCur) !== null ||
        (rawCur.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? ''))
      ) {
        break;
      }
      paraLines.push(rawCur);
      i += 1;
    }
    blocks.push({ type: 'paragraph', children: parseInlineMarkdown(paraLines.join('\n')) });
  }

  return blocks;
}
