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

  it('parses tab-indented nested mixed lists (ul -> ol -> ul) and preserves numbering', () => {
    const md = [
      '- content: focus issue',
      '\t1. mouse click',
      '\t\t- works fine',
      '\t2. keyboard move',
      '\t\t- esc leaks',
      '\t\t- filter inactive',
      '- goal: criteria',
      '\t1. keyboard works',
      '\t2. check extras',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks).toHaveLength(1);
    const root = blocks[0];
    expect(root?.type).toBe('list');
    if (root?.type !== 'list') return;

    expect(root.ordered).toBe(false);
    expect(root.items).toHaveLength(2);

    const contentSub = root.items[0]?.subLists;
    expect(contentSub).toHaveLength(1);
    expect(contentSub?.[0]?.ordered).toBe(true);
    expect(contentSub?.[0]?.items).toHaveLength(2);
    expect(contentSub?.[0]?.items[0]?.subLists[0]?.ordered).toBe(false);
    expect(contentSub?.[0]?.items[0]?.subLists[0]?.items).toHaveLength(1);
    expect(contentSub?.[0]?.items[1]?.subLists[0]?.items).toHaveLength(2);

    const goalSub = root.items[1]?.subLists;
    expect(goalSub).toHaveLength(1);
    expect(goalSub?.[0]?.ordered).toBe(true);
    expect(goalSub?.[0]?.items).toHaveLength(2);
  });

  it('preserves tab characters in paragraphs, blockquotes, list text, and code blocks', () => {
    const md = [
      '\tindented paragraph',
      'colA\tcolB',
      '',
      '>\tquoted with tab',
      '',
      '-\t\tlist item with extra tab',
      '',
      '```ts',
      '\tconst x = 1;',
      '```',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'blockquote', 'list', 'code']);

    const para = blocks[0];
    expect(para?.type === 'paragraph' && para.children[0]).toEqual({
      type: 'text',
      value: '\tindented paragraph\ncolA\tcolB',
    });

    const quote = blocks[1];
    expect(quote?.type === 'blockquote' && quote.lines[0]?.[0]).toEqual({
      type: 'text',
      value: '\tquoted with tab',
    });

    const list = blocks[2];
    expect(list?.type === 'list' && list.items[0]?.children[0]).toEqual({
      type: 'text',
      value: '\tlist item with extra tab',
    });

    const code = blocks[3];
    expect(code?.type === 'code' && code.code).toBe('\tconst x = 1;');
  });

  it('supports extended fences, tables without blank line, alignments, escaped pipes, and extended inline syntax', () => {
    const md = [
      'Intro paragraph',
      '| Left | Center | Right |',
      '| :--- | :---: | ---: |',
      '| a\\|b | __bold__ and _em_ | snake_case_name |',
      '',
      '````markdown',
      '```ts',
      'const inner = true;',
      '```',
      '````',
      '',
      '~~~sh',
      'echo hi',
      '~~~',
      '',
      '\\*literal\\* and ![logo](https://example.com/logo.png) and ![bad](javascript:alert(1))',
    ].join('\n');

    const blocks = parseMarkdown(md);
    expect(blocks.map((b) => b.type)).toEqual(['paragraph', 'table', 'code', 'code', 'paragraph']);

    const table = blocks[1];
    expect(table?.type).toBe('table');
    if (table?.type === 'table') {
      expect(table.alignments).toEqual(['left', 'center', 'right']);
      expect(table.rows[0]?.[0]).toEqual([{ type: 'text', value: 'a|b' }]);
      expect(table.rows[0]?.[1]?.some((n) => n.type === 'strong')).toBe(true);
      expect(table.rows[0]?.[1]?.some((n) => n.type === 'em')).toBe(true);
      expect(table.rows[0]?.[2]).toEqual([{ type: 'text', value: 'snake_case_name' }]);
    }

    const quadFence = blocks[2];
    expect(quadFence?.type === 'code' && quadFence.code).toContain('```ts');

    const tildeFence = blocks[3];
    expect(tildeFence?.type === 'code' && tildeFence.language).toBe('sh');

    const lastPara = blocks[4];
    expect(lastPara?.type).toBe('paragraph');
    if (lastPara?.type === 'paragraph') {
      expect(lastPara.children[0]).toEqual({ type: 'text', value: '*literal* and ' });
      const images = lastPara.children.filter((n) => n.type === 'image');
      expect(images).toEqual([{ type: 'image', alt: 'logo', src: 'https://example.com/logo.png' }]);
    }
  });
});
