import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { describe, expect, it, vi } from 'vitest';
import type { BackendApi } from '@/contracts/backendApi';
import type { DirListing } from '@/contracts/generated';
import { useExplorerTree } from './useExplorerTree';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

function makeListing(path: string, childName: string): DirListing {
  return {
    path,
    parentPath: 'C:\\root',
    readTimeMs: 1,
    entries: [
      {
        name: childName,
        path: `${path}\\${childName}`,
        extension: 'txt',
        kind: 'file',
        sizeBytes: 10,
        modifiedMs: 1,
        isHidden: false,
        isReadOnly: false,
        isSystem: false,
        iconKey: 'ext:txt',
      },
    ],
  };
}

describe('useExplorerTree regression', () => {
  it('keeps a folder collapsed even if an in-flight refreshExpandedFolders resolves afterwards', async () => {
    let resolveRefresh!: (value: DirListing) => void;
    let callCount = 0;

    const api = {
      explorerListDir: vi.fn((path: string) => {
        callCount += 1;
        if (callCount === 1) {
          return Promise.resolve(makeListing(path, 'a.txt'));
        }
        return new Promise<DirListing>((resolve) => {
          resolveRefresh = resolve;
        });
      }),
    } as unknown as BackendApi;

    let latest!: ReturnType<typeof useExplorerTree>;
    function Harness() {
      latest = useExplorerTree({
        api,
        isLiveBackend: true,
        rootPath: 'C:\\root',
        showHiddenFiles: false,
        onError: () => {},
      });
      return null;
    }

    const host = document.createElement('div');
    const root = createRoot(host);
    await act(async () => {
      root.render(<Harness />);
    });

    // 1. Expand folder
    await act(async () => {
      latest.toggleExpand('C:\\root\\sub');
    });
    expect(latest.expandedPaths.has('C:\\root\\sub')).toBe(true);

    // 2. Start an in-flight refreshExpandedFolders while folder is expanded
    let refreshPromise!: Promise<void>;
    act(() => {
      refreshPromise = latest.refreshExpandedFolders();
    });

    // 3. User clicks collapse BEFORE the in-flight refresh completes
    act(() => {
      latest.toggleExpand('C:\\root\\sub');
    });
    expect(latest.expandedPaths.has('C:\\root\\sub')).toBe(false);

    // 4. Now the stale refresh resolves — folder MUST remain collapsed!
    await act(async () => {
      resolveRefresh(makeListing('C:\\root\\sub', 'b.txt'));
      await refreshPromise;
    });
    expect(latest.expandedPaths.has('C:\\root\\sub')).toBe(false);

    await act(async () => {
      root.unmount();
    });
  });
});
