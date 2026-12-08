import { describe, expect, it } from 'vitest';
import { parseInlineMarkdown, parseMarkdown } from './markdown';

describe('explorer markdown parser', () => {
  it('parses headings, code blocks, lists, tasks, blockquotes, tables, and hr', () => {
    const md = [
      '# Title',
      '',
      'Hello **bold** and `code` with [docs](https://example.com) and [bad](javascript:alert(1)).',
      '',
      '```c',
      'int main() { return 0; }',
      '```',
      '',
      '- [x] Done task',
      '- [ ] Pending task',
      '',
      '> Quoted line',
      '',
      '| Name | Type |',
      '| --- | --- |',
      '| a.txt | TXT |',
      '',
      '---',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual([
      'heading',
      'paragraph',
      'code',
      'list',
      'blockquote',
      'table',
      'hr',
    ]);

    const codeBlock = blocks[2];
    expect(codeBlock?.type === 'code' && codeBlock.language).toBe('c');

    const listBlock = blocks[3];
    expect(listBlock?.type === 'list' && listBlock.items[0]?.checked).toBe(true);
    expect(listBlock?.type === 'list' && listBlock.items[1]?.checked).toBe(false);

    const tableBlock = blocks[5];
    expect(tableBlock?.type === 'table' && tableBlock.headers).toHaveLength(2);
    expect(tableBlock?.type === 'table' && tableBlock.rows).toHaveLength(1);
  });

  it('strips unsafe link schemes from inline markdown', () => {
    const inline = parseInlineMarkdown('[safe](https://ok.dev) [xss](javascript:void(0))');
    const links = inline.filter((n) => n.type === 'link');
    expect(links).toHaveLength(1);
    expect(links[0]?.type === 'link' && links[0].href).toBe('https://ok.dev');
  });
});
