import { describe, expect, it } from 'vitest';
import type { FileEntry } from '@/contracts/generated';
import {
  DEFAULT_FILE_COLOR_RULES,
  filterEntries,
  matchFileColor,
  sortFileEntries,
} from '@/domain/explorer';
import { DEFAULT_KEYBINDINGS } from '@/domain/shortcuts';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';

function buildSyntheticEntries(count: number): FileEntry[] {
  const exts = ['.ts', '.tsx', '.rs', '.json', '.md', '.exe', '.zip', '.png', '.log', ''];
  const entries: FileEntry[] = new Array(count);
  for (let i = 0; i < count; i += 1) {
    const isDir = i % 20 === 0;
    const ext = isDir ? '' : (exts[i % exts.length] ?? '');
    const name = isDir ? `folder_${i}` : `file_${i}${ext}`;
    entries[i] = {
      name,
      path: `C:\\Bench\\${name}`,
      kind: isDir ? 'directory' : 'file',
      sizeBytes: isDir ? 0 : (i * 4096) % 50_000_000,
      modifiedMs: 1_700_000_000_000 + i * 1000,
      extension: ext ? ext.slice(1) : '',
      isHidden: i % 50 === 0,
      isReadOnly: false,
      isSystem: false,
      iconKey: isDir ? 'dir' : `ext:${ext || 'none'}`,
    };
  }
  return entries;
}

describe('Phase 6 NFR benchmarks & invariants', () => {
  it('processes 10,000-entry folder (sort + filter + viewport color match) within 100ms', () => {
    const entries = buildSyntheticEntries(10_000);

    // Warm-up JIT once on small slice.
    sortFileEntries(entries.slice(0, 100), 'name', 'asc');

    const start = performance.now();
    const filtered = filterEntries(entries, '');
    const sorted = sortFileEntries(filtered, 'name', 'asc');
    // Simulate virtualized viewport of 40 visible rows (24px each in ~960px container).
    const viewportColors = sorted
      .slice(0, 40)
      .map((entry) => matchFileColor(entry, DEFAULT_FILE_COLOR_RULES));
    const elapsedMs = performance.now() - start;

    expect(sorted).toHaveLength(10_000);
    expect(viewportColors).toHaveLength(40);
    expect(elapsedMs).toBeLessThan(100);
  });

  it('switches explorer <-> terminal mode well within 50ms budget', () => {
    const store = useLayoutStore.getState();
    store.resetLayout();

    // Prime terminal session in pane-1 (keepAlive=true by default).
    store.togglePaneMode('pane-1');
    expect(getActiveTab(useLayoutStore.getState().panes['pane-1'])?.activeView).toBe('terminal');

    const samples: number[] = [];
    for (let i = 0; i < 20; i += 1) {
      const t0 = performance.now();
      useLayoutStore.getState().togglePaneMode('pane-1');
      samples.push(performance.now() - t0);
    }

    const maxMs = Math.max(...samples);
    expect(maxMs).toBeLessThan(50);
  });

  it('preserves Ctrl+Backquote mode toggle invariant', () => {
    const binding = DEFAULT_KEYBINDINGS.find((b) => b.commandId === 'pane.toggleMode');
    expect(binding?.shortcut).toBe('Control+Backquote');
  });
});
