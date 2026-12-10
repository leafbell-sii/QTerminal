import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { BackendApi } from '@/contracts/backendApi';
import type { FileEntry } from '@/contracts/generated';
import { createTranslator } from '@/shared/i18n';
import { InlineFileViewer } from './InlineFileViewer';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeMarkdownEntry(): FileEntry {
  return {
    name: 'Unsolved.md',
    path: 'C:\\work\\Unsolved.md',
    extension: 'md',
    kind: 'file',
    sizeBytes: 120,
    modifiedMs: 1,
    isHidden: false,
    isReadOnly: false,
    isSystem: false,
    iconKey: 'ext:md',
  };
}

describe('InlineFileViewer markdown tab preview and editor regression', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const host of hosts) {
      host.remove();
    }
    hosts.length = 0;
    vi.restoreAllMocks();
  });

  it('renders tab-nested lists and tab-indented paragraphs in preview, and inserts/removes literal tabs in edit mode', async () => {
    const initialMd = [
      '- root item',
      '\t1. first sub',
      '\t\t- leaf item',
      '\t2. second sub',
      '',
      '\tindented paragraph',
    ].join('\n');

    const api = {
      explorerReadFilePreview: vi.fn().mockResolvedValue({
        path: 'C:\\work\\Unsolved.md',
        kind: 'text',
        content: initialMd,
        sizeBytes: initialMd.length,
        lineEnding: 'LF',
        encoding: 'UTF-8',
        isReadOnly: false,
      }),
      explorerWriteTextFile: vi.fn().mockResolvedValue({ bytesWritten: 10 }),
    } as unknown as BackendApi;

    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <InlineFileViewer
          entry={makeMarkdownEntry()}
          api={api}
          isLiveBackend
          onClose={() => {}}
          onSaved={() => {}}
          onOpenExternal={() => {}}
          t={createTranslator('ko')}
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    // Preview mode renders nested ul > li > ol > li > ul structure
    const preview = host.querySelector('.qt-md-preview');
    expect(preview).not.toBeNull();
    expect(preview?.querySelector('ul > li > ol')).not.toBeNull();
    expect(preview?.querySelectorAll('ul > li > ol > li')).toHaveLength(2);
    expect(preview?.querySelector('ul > li > ol > li > ul > li')?.textContent).toBe('leaf item');
    expect(preview?.querySelector('p')?.textContent).toBe('\tindented paragraph');

    // Switch to Edit mode
    const editBtn = Array.from(host.querySelectorAll('.qt-viewer__seg-btn'))[1] as HTMLButtonElement;
    expect(editBtn).toBeDefined();
    await act(async () => {
      editBtn.click();
    });

    const textarea = host.querySelector<HTMLTextAreaElement>('.qt-viewer__textarea');
    expect(textarea).not.toBeNull();
    expect(document.activeElement).toBe(textarea);

    // Press Tab at start of buffer -> inserts literal '\t' (not two spaces)
    textarea!.setSelectionRange(0, 0);
    await act(async () => {
      textarea!.dispatchEvent(
        new KeyboardEvent('keydown', { key: 'Tab', code: 'Tab', bubbles: true, cancelable: true }),
      );
    });
    expect(textarea!.value.startsWith('\t- root item')).toBe(true);

    // Press Shift+Tab -> removes the leading '\t'
    textarea!.setSelectionRange(1, 1);
    await act(async () => {
      textarea!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Tab',
          code: 'Tab',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(textarea!.value.startsWith('- root item')).toBe(true);

    // Press Enter on an indented line -> preserves leading tabs
    const indentedLineEnd = textarea!.value.indexOf('\n', textarea!.value.indexOf('\t1. first sub'));
    textarea!.setSelectionRange(indentedLineEnd, indentedLineEnd);
    await act(async () => {
      textarea!.dispatchEvent(
        new KeyboardEvent('keydown', {
          key: 'Enter',
          code: 'Enter',
          bubbles: true,
          cancelable: true,
        }),
      );
    });
    expect(textarea!.value).toContain('\t1. first sub\n\t\n\t\t- leaf item');

    act(() => {
      root.unmount();
    });
  });

  it('opens external markdown links via onOpenExternal and renders table alignments and safe images', async () => {
    const md = [
      '| H1 | H2 |',
      '| :---: | ---: |',
      '| [docs](https://example.com/docs) | ![img](https://example.com/a.png) |',
    ].join('\n');

    const api = {
      explorerReadFilePreview: vi.fn().mockResolvedValue({
        path: 'C:\\work\\Unsolved.md',
        kind: 'text',
        content: md,
        sizeBytes: md.length,
        lineEnding: 'LF',
        encoding: 'UTF-8',
        isReadOnly: false,
      }),
    } as unknown as BackendApi;

    const onOpenExternal = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <InlineFileViewer
          entry={makeMarkdownEntry()}
          api={api}
          isLiveBackend
          onClose={() => {}}
          onSaved={() => {}}
          onOpenExternal={onOpenExternal}
          t={createTranslator('ko')}
        />,
      );
      await Promise.resolve();
      await Promise.resolve();
    });

    const ths = host.querySelectorAll<HTMLTableCellElement>('.qt-md-table th');
    expect(ths[0]?.style.textAlign).toBe('center');
    expect(ths[1]?.style.textAlign).toBe('right');
    expect(host.querySelector<HTMLImageElement>('.qt-md-img')?.src).toBe('https://example.com/a.png');

    const link = host.querySelector<HTMLAnchorElement>('.qt-md-link');
    expect(link).not.toBeNull();
    await act(async () => {
      link!.click();
    });
    expect(onOpenExternal).toHaveBeenCalledWith('https://example.com/docs');

    act(() => {
      root.unmount();
    });
  });
});
