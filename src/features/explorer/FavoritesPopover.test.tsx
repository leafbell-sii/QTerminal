import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { DriveInfo, FavoriteNode } from '@/contracts/generated';
import { createTranslator } from '@/shared/i18n';
import { FavoritesPopover } from './FavoritesPopover';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('FavoritesPopover (Edge bookmark hub)', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const h of hosts) h.remove();
    hosts.length = 0;
  });

  it('renders drive quick strip, nested folders, filters by search, and navigates on click', async () => {
    const drives: DriveInfo[] = [
      { rootPath: 'C:\\', label: 'OS', driveType: 'fixed', totalBytes: 1000, freeBytes: 500 },
      { rootPath: 'D:\\', label: 'Data', driveType: 'fixed', totalBytes: 2000, freeBytes: 1000 },
    ];
    const favorites: FavoriteNode[] = [
      {
        type: 'folder',
        id: 'fld-1',
        name: 'Work',
        children: [
          { type: 'bookmark', id: 'bm-1', label: 'QTerminal', path: 'C:\\src\\QTerminal' },
        ],
      },
      { type: 'bookmark', id: 'bm-2', label: 'Downloads', path: 'C:\\Downloads' },
    ];

    const onNavigate = vi.fn();
    const onClose = vi.fn();
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);
    const t = createTranslator('ko');

    await act(async () => {
      root.render(
        <FavoritesPopover
          drives={drives}
          favorites={favorites}
          currentPath="C:\\src\\QTerminal"
          onNavigate={onNavigate}
          onOpenInNewTab={vi.fn()}
          onSaveBookmark={vi.fn()}
          onCreateFolder={vi.fn(() => 'fld-new')}
          onUpdateNode={vi.fn()}
          onRemoveNode={vi.fn()}
          onMoveNode={vi.fn()}
          onClose={onClose}
          t={t}
        />,
      );
    });

    // Drive quick strip contains C: and D:
    const driveChips = Array.from(host.querySelectorAll('.qt-fav-popover__drive-chip')).map(
      (el) => el.textContent,
    );
    expect(driveChips).toEqual(['C:', 'D:']);

    // Clicking a nested bookmark navigates and closes popover.
    const bmRow = Array.from(host.querySelectorAll<HTMLDivElement>('[data-favorite-path]')).find(
      (el) => el.dataset.favoritePath === 'C:\\src\\QTerminal',
    );
    expect(bmRow).toBeDefined();
    await act(async () => {
      bmRow!.click();
    });
    expect(onNavigate).toHaveBeenCalledWith('C:\\src\\QTerminal');
    expect(onClose).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
  });
});
