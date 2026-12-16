import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { FileEntry, GitDirStatusDto } from '@/contracts/generated';
import { buildGitStatusLookup, DEFAULT_FILE_COLOR_RULES, type TreeRow } from '@/domain/explorer';
import { createTranslator } from '@/shared/i18n';
import { AddressBar } from './AddressBar';
import { FileTable } from './FileTable';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

vi.mock('@tanstack/react-virtual', () => ({
  useVirtualizer: ({ count }: { count: number }) => ({
    getTotalSize: () => count * 24,
    getVirtualItems: () =>
      Array.from({ length: count }, (_, index) => ({
        index,
        key: index,
        start: index * 24,
        size: 24,
      })),
    scrollToIndex: () => {},
    measure: () => {},
    measureElement: () => {},
  }),
}));

describe('Explorer Git status UI', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const host of hosts) {
      host.remove();
    }
    hosts.length = 0;
  });

  it('renders branch pill in AddressBar and Git badges + ignored dimming in FileTable while keeping extension colors', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);

    const gitDto: GitDirStatusDto = {
      isRepo: true,
      repoRoot: 'C:\\repo',
      branch: 'feat/git-ui',
      entries: [
        { path: 'C:\\repo\\src\\main.ts', status: 'modified', staged: false, unstaged: true },
        { path: 'C:\\repo\\README.md', status: 'untracked', staged: false, unstaged: true },
        { path: 'C:\\repo\\node_modules', status: 'ignored', staged: false, unstaged: false },
      ],
    };
    const gitLookup = buildGitStatusLookup(gitDto);

    const entries: FileEntry[] = [
      {
        name: 'src',
        path: 'C:\\repo\\src',
        extension: '',
        kind: 'directory',
        sizeBytes: 0,
        modifiedMs: 1_700_000_000_000,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'folder',
      },
      {
        name: 'README.md',
        path: 'C:\\repo\\README.md',
        extension: 'md',
        kind: 'file',
        sizeBytes: 120,
        modifiedMs: 1_700_000_000_000,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'ext:md',
      },
      {
        name: 'node_modules',
        path: 'C:\\repo\\node_modules',
        extension: '',
        kind: 'directory',
        sizeBytes: 0,
        modifiedMs: 1_700_000_000_000,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'folder',
      },
    ];

    const rows: TreeRow[] = entries.map((entry) => ({
      entry,
      depth: 0,
      parentPath: 'C:\\repo',
      isExpanded: false,
      isLoading: false,
      isPinned: false,
    }));

    const t = createTranslator('ko');

    act(() => {
      root.render(
        <div>
          <AddressBar
            drives={[]}
            path="C:\\repo"
            canBack={false}
            canForward={false}
            canUp={true}
            showHidden={false}
            prioritizePinned={true}
            viewMode="details"
            isFavorited={false}
            isFavoritesHubOpen={false}
            gitBranch={gitLookup?.branch}
            editing={false}
            onStartEdit={() => {}}
            onCancelEdit={() => {}}
            onNavigate={() => {}}
            onBack={() => {}}
            onForward={() => {}}
            onUp={() => {}}
            onRefresh={() => {}}
            onToggleHidden={() => {}}
            onTogglePrioritizePinned={() => {}}
            onViewModeChange={() => {}}
            onToggleFavorite={() => {}}
            onToggleFavoritesHub={() => {}}
            t={t}
          />
          <FileTable
            rows={rows}
            selectedPaths={new Set()}
            checkedPaths={new Set()}
            allVisibleChecked={false}
            someVisibleChecked={false}
            cutPathSet={new Set()}
            sortField="name"
            sortOrder="asc"
            theme="dark"
            enableFileColorCoding={true}
            colorRules={DEFAULT_FILE_COLOR_RULES}
            renamingPath={null}
            focusedIndex={-1}
            gitLookup={gitLookup}
            onSortChange={() => {}}
            onToggleCheck={() => {}}
            onToggleCheckAll={() => {}}
            onToggleExpand={() => {}}
            onTogglePin={() => {}}
            onOpenInlineViewer={() => {}}
            onRowClick={() => {}}
            onRowDoubleClick={() => {}}
            onRowContextMenu={() => {}}
            onCommitRename={() => {}}
            onCancelRename={() => {}}
            t={t}
          />
        </div>,
      );
    });

    const branchEl = host.querySelector('.qt-explorer-git-branch__name');
    expect(branchEl?.textContent).toBe('feat/git-ui');

    const renderedRows = host.querySelectorAll('.qt-explorer-row');
    expect(renderedRows.length).toBe(3);

    // Folder `src` shows aggregated change dot
    const srcBadge = renderedRows[0]!.querySelector('.qt-git-badge');
    expect(srcBadge?.textContent).toBe('●');
    expect(srcBadge?.classList.contains('qt-git-badge--modified')).toBe(true);

    // File `README.md` shows `U` badge
    const readmeBadge = renderedRows[1]!.querySelector('.qt-git-badge');
    expect(readmeBadge?.textContent).toBe('U');
    expect(readmeBadge?.classList.contains('qt-git-badge--untracked')).toBe(true);

    // Ignored `node_modules` row is dimmed without noisy letter badge
    expect(renderedRows[2]!.classList.contains('qt-explorer-row--git-ignored')).toBe(true);
    expect(renderedRows[2]!.querySelector('.qt-git-badge')).toBeNull();

    act(() => {
      root.unmount();
    });
  });
});
