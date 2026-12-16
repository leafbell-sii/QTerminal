import { describe, expect, it } from 'vitest';
import type { FavoriteNode } from '@/contracts/generated';
import {
  addFolder,
  collectAllFolderIds,
  collectFolderOptions,
  filterFavoriteTree,
  findBookmarkByPath,
  isDescendantFolder,
  isPathFavorited,
  moveFavoriteNode,
  removeBookmarkByPath,
  removeFavoriteNode,
  updateFavoriteNode,
  upsertBookmark,
} from './favoriteTree';

describe('domain/explorer favoriteTree', () => {
  it('supports nested folder creation, bookmark upsert, and recursive path lookup', () => {
    const initial: FavoriteNode[] = [];
    const { nodes: withWork, createdId: workId } = addFolder(initial, null, 'Work', 'fld-work');
    const { nodes: withSub, createdId: subId } = addFolder(withWork, workId, 'Backend', 'fld-sub');

    const withBm = upsertBookmark(withSub, subId, {
      id: 'fav-api',
      label: 'API Server',
      path: 'D:/Work/api/',
    });

    expect(isPathFavorited(withBm, 'd:\\work\\api')).toBe(true);
    const found = findBookmarkByPath(withBm, 'D:\\Work\\api');
    expect(found?.parentFolderId).toBe('fld-sub');
    expect(found?.node.label).toBe('API Server');
    expect(collectFolderOptions(withBm)).toEqual([
      { id: 'fld-work', name: 'Work', depth: 0 },
      { id: 'fld-sub', name: 'Backend', depth: 1 },
    ]);
    expect(collectAllFolderIds(withBm)).toEqual(['fld-work', 'fld-sub']);
  });

  it('prevents circular folder nesting when moving or updating a folder', () => {
    const tree: FavoriteNode[] = [
      {
        type: 'folder',
        id: 'fld-parent',
        name: 'Parent',
        children: [
          {
            type: 'folder',
            id: 'fld-child',
            name: 'Child',
            children: [],
          },
        ],
      },
    ];

    expect(isDescendantFolder(tree, 'fld-parent', 'fld-child')).toBe(true);
    expect(isDescendantFolder(tree, 'fld-parent', 'fld-parent')).toBe(true);

    const movedSelf = moveFavoriteNode(tree, 'fld-parent', 'fld-child');
    expect(movedSelf).toEqual(tree);

    const updatedSelf = updateFavoriteNode(tree, 'fld-parent', { parentFolderId: 'fld-child' });
    expect(updatedSelf).toEqual(tree);
  });

  it('moves bookmarks across folders and reorders within the same parent', () => {
    const tree: FavoriteNode[] = [
      { type: 'bookmark', id: 'b1', label: 'First', path: 'C:\\A' },
      { type: 'bookmark', id: 'b2', label: 'Second', path: 'C:\\B' },
      { type: 'folder', id: 'f1', name: 'Folder', children: [] },
    ];

    const reordered = moveFavoriteNode(tree, 'b1', null, 2);
    expect(reordered.map((n) => n.id)).toEqual(['b2', 'b1', 'f1']);

    const nested = moveFavoriteNode(reordered, 'b2', 'f1');
    expect(nested.map((n) => n.id)).toEqual(['b1', 'f1']);
    const folder = nested[1];
    expect(folder?.type === 'folder' && folder.children.map((c) => c.id)).toEqual(['b2']);
  });

  it('filters tree while preserving matching ancestor folders and removes cleanly', () => {
    const tree: FavoriteNode[] = [
      {
        type: 'folder',
        id: 'f1',
        name: 'Projects',
        children: [
          { type: 'bookmark', id: 'b1', label: 'QTerminal', path: 'C:\\src\\QTerminal' },
          { type: 'bookmark', id: 'b2', label: 'Notes', path: 'C:\\docs\\notes' },
        ],
      },
      { type: 'bookmark', id: 'b3', label: 'Downloads', path: 'C:\\Downloads' },
    ];

    const filtered = filterFavoriteTree(tree, 'qterm');
    expect(filtered).toHaveLength(1);
    expect(filtered[0]?.type === 'folder' && filtered[0].children.map((c) => c.id)).toEqual(['b1']);

    const removedByPath = removeBookmarkByPath(tree, 'c:\\src\\qterminal');
    expect(isPathFavorited(removedByPath, 'C:\\src\\QTerminal')).toBe(false);

    const removedFolder = removeFavoriteNode(tree, 'f1');
    expect(removedFolder.map((n) => n.id)).toEqual(['b3']);
  });
});
