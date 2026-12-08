export type MarkdownInline =
  | { type: 'text'; value: string }
  | { type: 'code'; value: string }
  | { type: 'strong'; children: MarkdownInline[] }
  | { type: 'em'; children: MarkdownInline[] }
  | { type: 'del'; children: MarkdownInline[] }
  | { type: 'link'; text: string; href: string };

export interface MarkdownListItem {
  checked: boolean | null;
  children: MarkdownInline[];
}

export type MarkdownBlock =
  | { type: 'heading'; level: 1 | 2 | 3 | 4 | 5 | 6; children: MarkdownInline[] }
  | { type: 'paragraph'; children: MarkdownInline[] }
  | { type: 'code'; language: string; code: string }
  | { type: 'blockquote'; lines: MarkdownInline[][] }
  | { type: 'list'; ordered: boolean; items: MarkdownListItem[] }
  | { type: 'table'; headers: MarkdownInline[][]; rows: MarkdownInline[][][] }
  | { type: 'hr' };

function isSafeHref(url: string): boolean {
  const trimmed = url.trim().toLowerCase();
  return trimmed.startsWith('http://') || trimmed.startsWith('https://');
}

export function parseInlineMarkdown(input: string): MarkdownInline[] {
  const nodes: MarkdownInline[] = [];
  const tokenRe =
    /(`[^`\n]+`|\*\*[^*\n]+\*\*|~~[^~\n]+~~|\*[^*\n]+\*|\[([^\]\n]+)\]\(([^)\n]+)\))/g;

  let lastIdx = 0;
  let match: RegExpExecArray | null = tokenRe.exec(input);
  while (match !== null) {
    if (match.index > lastIdx) {
      nodes.push({ type: 'text', value: input.slice(lastIdx, match.index) });
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      nodes.push({ type: 'code', value: token.slice(1, -1) });
    } else if (token.startsWith('**') && token.endsWith('**')) {
      nodes.push({ type: 'strong', children: parseInlineMarkdown(token.slice(2, -2)) });
    } else if (token.startsWith('~~') && token.endsWith('~~')) {
      nodes.push({ type: 'del', children: parseInlineMarkdown(token.slice(2, -2)) });
    } else if (token.startsWith('*') && token.endsWith('*')) {
      nodes.push({ type: 'em', children: parseInlineMarkdown(token.slice(1, -1)) });
    } else if (match[2] !== undefined && match[3] !== undefined) {
      if (isSafeHref(match[3])) {
        nodes.push({ type: 'link', text: match[2], href: match[3].trim() });
      } else {
        nodes.push({ type: 'text', value: match[2] });
      }
    }
    lastIdx = match.index + token.length;
    match = tokenRe.exec(input);
  }
  if (lastIdx < input.length) {
    nodes.push({ type: 'text', value: input.slice(lastIdx) });
  }
  return nodes;
}

function splitTableRow(line: string): string[] {
  return line
    .trim()
    .replace(/^\|/, '')
    .replace(/\|$/, '')
    .split('|')
    .map((cell) => cell.trim());
}

function isTableSeparator(line: string): boolean {
  const trimmed = line.trim();
  if (!trimmed.includes('|') || !trimmed.includes('-')) return false;
  return /^\|?(\s*:?-{3,}:?\s*\|)+\s*:?-{3,}:?\s*\|?$/.test(trimmed);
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

    // Fenced code block
    const fenceMatch = /^```([^\s`]*)/.exec(trimmed);
    if (fenceMatch) {
      const language = fenceMatch[1] ?? '';
      const codeLines: string[] = [];
      i += 1;
      while (i < lines.length && !(lines[i] ?? '').trim().startsWith('```')) {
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
    const headingMatch = /^(#{1,6})\s+(.+)$/.exec(trimmed);
    if (headingMatch && headingMatch[1] && headingMatch[2]) {
      const level = headingMatch[1].length as 1 | 2 | 3 | 4 | 5 | 6;
      blocks.push({ type: 'heading', level, children: parseInlineMarkdown(headingMatch[2]) });
      i += 1;
      continue;
    }

    // GFM Table
    if (line.includes('|') && i + 1 < lines.length && isTableSeparator(lines[i + 1] ?? '')) {
      const headers = splitTableRow(line).map((cell) => parseInlineMarkdown(cell));
      i += 2;
      const rows: MarkdownInline[][][] = [];
      while (i < lines.length && (lines[i] ?? '').includes('|') && (lines[i] ?? '').trim()) {
        rows.push(splitTableRow(lines[i] ?? '').map((cell) => parseInlineMarkdown(cell)));
        i += 1;
      }
      blocks.push({ type: 'table', headers, rows });
      continue;
    }

    // Blockquote
    if (trimmed.startsWith('>')) {
      const quoteLines: MarkdownInline[][] = [];
      while (i < lines.length && (lines[i] ?? '').trim().startsWith('>')) {
        quoteLines.push(parseInlineMarkdown((lines[i] ?? '').trim().replace(/^>\s?/, '')));
        i += 1;
      }
      blocks.push({ type: 'blockquote', lines: quoteLines });
      continue;
    }

    // Unordered or task list
    if (/^[-*+]\s+/.test(trimmed)) {
      const items: MarkdownListItem[] = [];
      while (i < lines.length && /^[-*+]\s+/.test((lines[i] ?? '').trim())) {
        const rawItem = (lines[i] ?? '').trim().replace(/^[-*+]\s+/, '');
        const taskMatch = /^\[([ xX])\]\s*(.*)$/.exec(rawItem);
        if (taskMatch && taskMatch[1] !== undefined && taskMatch[2] !== undefined) {
          items.push({
            checked: taskMatch[1].toLowerCase() === 'x',
            children: parseInlineMarkdown(taskMatch[2]),
          });
        } else {
          items.push({ checked: null, children: parseInlineMarkdown(rawItem) });
        }
        i += 1;
      }
      blocks.push({ type: 'list', ordered: false, items });
      continue;
    }

    // Ordered list
    if (/^\d+\.\s+/.test(trimmed)) {
      const items: MarkdownListItem[] = [];
      while (i < lines.length && /^\d+\.\s+/.test((lines[i] ?? '').trim())) {
        const rawItem = (lines[i] ?? '').trim().replace(/^\d+\.\s+/, '');
        items.push({ checked: null, children: parseInlineMarkdown(rawItem) });
        i += 1;
      }
      blocks.push({ type: 'list', ordered: true, items });
      continue;
    }

    // Paragraph (accumulate consecutive plain lines)
    const paraLines: string[] = [];
    while (i < lines.length) {
      const cur = (lines[i] ?? '').trim();
      if (
        !cur ||
        cur.startsWith('```') ||
        /^(#{1,6})\s+/.test(cur) ||
        /^(-{3,}|\*{3,}|_{3,})$/.test(cur) ||
        cur.startsWith('>') ||
        /^[-*+]\s+/.test(cur) ||
        /^\d+\.\s+/.test(cur)
      ) {
        break;
      }
      paraLines.push(lines[i] ?? '');
      i += 1;
    }
    blocks.push({ type: 'paragraph', children: parseInlineMarkdown(paraLines.join(' ')) });
  }

  return blocks;
}
