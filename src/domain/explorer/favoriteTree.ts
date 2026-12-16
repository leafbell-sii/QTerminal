import type { FavoriteNode } from '@/contracts/generated';

export type FavoriteFolderNode = Extract<FavoriteNode, { type: 'folder' }>;
export type FavoriteBookmarkNode = Extract<FavoriteNode, { type: 'bookmark' }>;

export interface FolderOption {
  id: string;
  name: string;
  depth: number;
}

export interface FoundBookmark {
  node: FavoriteBookmarkNode;
  parentFolderId: string | null;
}

export interface FoundNode {
  node: FavoriteNode;
  parentFolderId: string | null;
  index: number;
}

export const DEFAULT_FAVORITE_NODES: readonly FavoriteNode[] = [
  {
    type: 'bookmark',
    id: 'fav-desktop',
    label: 'Desktop',
    path: '%USERPROFILE%\\Desktop',
  },
  {
    type: 'bookmark',
    id: 'fav-downloads',
    label: 'Downloads',
    path: '%USERPROFILE%\\Downloads',
  },
];

let favSeq = 1;

export function createFavoriteId(prefix: 'fav' | 'fld'): string {
  favSeq += 1;
  return `${prefix}-${Date.now().toString(36)}-${favSeq}`;
}

export function normalizeFavoritePath(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/\//g, '\\');
  if (!trimmed) return '';
  if (/^[a-zA-Z]:\\*$/.test(trimmed)) {
    return `${trimmed[0]!.toUpperCase()}:\\`;
  }
  return trimmed.replace(/\\+$/, '');
}

export function favoritePathKey(rawPath: string): string {
  return normalizeFavoritePath(rawPath).toLowerCase();
}

export function deriveFavoriteLabel(rawPath: string): string {
  const normalized = normalizeFavoritePath(rawPath);
  if (!normalized) return 'Folder';
  if (/^[a-zA-Z]:\\$/.test(normalized)) {
    return normalized.slice(0, 2);
  }
  const parts = normalized.split('\\').filter(Boolean);
  return parts[parts.length - 1] ?? normalized;
}

export function findBookmarkByPath(
  nodes: readonly FavoriteNode[],
  targetPath: string,
  parentFolderId: string | null = null,
): FoundBookmark | null {
  const targetKey = favoritePathKey(targetPath);
  if (!targetKey) return null;

  for (const node of nodes) {
    if (node.type === 'bookmark') {
      if (favoritePathKey(node.path) === targetKey) {
        return { node, parentFolderId };
      }
    } else {
      const nested = findBookmarkByPath(node.children, targetPath, node.id);
      if (nested) return nested;
    }
  }
  return null;
}

export function isPathFavorited(
  nodes: readonly FavoriteNode[],
  targetPath: string,
): boolean {
  return findBookmarkByPath(nodes, targetPath) !== null;
}

export function findNodeById(
  nodes: readonly FavoriteNode[],
  nodeId: string,
  parentFolderId: string | null = null,
): FoundNode | null {
  for (let i = 0; i < nodes.length; i += 1) {
    const node = nodes[i]!;
    if (node.id === nodeId) {
      return { node, parentFolderId, index: i };
    }
    if (node.type === 'folder') {
      const nested = findNodeById(node.children, nodeId, node.id);
      if (nested) return nested;
    }
  }
  return null;
}

export function isDescendantFolder(
  nodes: readonly FavoriteNode[],
  ancestorFolderId: string,
  candidateId: string,
): boolean {
  if (ancestorFolderId === candidateId) return true;
  const found = findNodeById(nodes, ancestorFolderId);
  if (!found || found.node.type !== 'folder') return false;
  return findNodeById(found.node.children, candidateId) !== null;
}

export function collectFolderOptions(
  nodes: readonly FavoriteNode[],
  depth = 0,
): FolderOption[] {
  const result: FolderOption[] = [];
  for (const node of nodes) {
    if (node.type === 'folder') {
      result.push({ id: node.id, name: node.name, depth });
      result.push(...collectFolderOptions(node.children, depth + 1));
    }
  }
  return result;
}

export function collectAllFolderIds(nodes: readonly FavoriteNode[]): string[] {
  const ids: string[] = [];
  for (const node of nodes) {
    if (node.type === 'folder') {
      ids.push(node.id);
      ids.push(...collectAllFolderIds(node.children));
    }
  }
  return ids;
}

export function filterFavoriteTree(
  nodes: readonly FavoriteNode[],
  rawQuery: string,
): FavoriteNode[] {
  const query = rawQuery.trim().toLowerCase();
  if (!query) return [...nodes];

  const filtered: FavoriteNode[] = [];
  for (const node of nodes) {
    if (node.type === 'bookmark') {
      if (
        node.label.toLowerCase().includes(query) ||
        node.path.toLowerCase().includes(query)
      ) {
        filtered.push(node);
      }
    } else {
      const folderMatches = node.name.toLowerCase().includes(query);
      const matchingChildren = folderMatches
        ? node.children
        : filterFavoriteTree(node.children, query);
      if (folderMatches || matchingChildren.length > 0) {
        filtered.push({ ...node, children: matchingChildren });
      }
    }
  }
  return filtered;
}

function insertIntoParent(
  nodes: readonly FavoriteNode[],
  parentFolderId: string | null,
  nodeToInsert: FavoriteNode,
  targetIndex?: number,
): FavoriteNode[] {
  if (parentFolderId === null) {
    const next = [...nodes];
    const idx =
      targetIndex === undefined
        ? next.length
        : Math.max(0, Math.min(next.length, targetIndex));
    next.splice(idx, 0, nodeToInsert);
    return next;
  }

  return nodes.map((node) => {
    if (node.type !== 'folder') return node;
    if (node.id === parentFolderId) {
      const nextChildren = [...node.children];
      const idx =
        targetIndex === undefined
          ? nextChildren.length
          : Math.max(0, Math.min(nextChildren.length, targetIndex));
      nextChildren.splice(idx, 0, nodeToInsert);
      return { ...node, children: nextChildren };
    }
    return {
      ...node,
      children: insertIntoParent(node.children, parentFolderId, nodeToInsert, targetIndex),
    };
  });
}

export function removeFavoriteNode(
  nodes: readonly FavoriteNode[],
  nodeId: string,
): FavoriteNode[] {
  const next: FavoriteNode[] = [];
  for (const node of nodes) {
    if (node.id === nodeId) continue;
    if (node.type === 'folder') {
      next.push({ ...node, children: removeFavoriteNode(node.children, nodeId) });
    } else {
      next.push(node);
    }
  }
  return next;
}

export function removeBookmarkByPath(
  nodes: readonly FavoriteNode[],
  targetPath: string,
): FavoriteNode[] {
  const found = findBookmarkByPath(nodes, targetPath);
  if (!found) return [...nodes];
  return removeFavoriteNode(nodes, found.node.id);
}

export function upsertBookmark(
  nodes: readonly FavoriteNode[],
  parentFolderId: string | null,
  entry: { label: string; path: string; id?: string },
): FavoriteNode[] {
  const normalizedPath = normalizeFavoritePath(entry.path);
  if (!normalizedPath) return [...nodes];
  const label = entry.label.trim() || deriveFavoriteLabel(normalizedPath);

  const existing = findBookmarkByPath(nodes, normalizedPath);
  if (existing) {
    return updateFavoriteNode(nodes, existing.node.id, {
      label,
      path: normalizedPath,
      parentFolderId,
    });
  }

  const bookmark: FavoriteBookmarkNode = {
    type: 'bookmark',
    id: entry.id ?? createFavoriteId('fav'),
    label,
    path: normalizedPath,
  };
  return insertIntoParent(nodes, parentFolderId, bookmark);
}

export function addFolder(
  nodes: readonly FavoriteNode[],
  parentFolderId: string | null,
  name: string,
  id?: string,
): { nodes: FavoriteNode[]; createdId: string } {
  const trimmed = name.trim() || '새 폴더';
  const createdId = id ?? createFavoriteId('fld');
  const folder: FavoriteFolderNode = {
    type: 'folder',
    id: createdId,
    name: trimmed,
    children: [],
  };
  return {
    nodes: insertIntoParent(nodes, parentFolderId, folder),
    createdId,
  };
}

export function updateFavoriteNode(
  nodes: readonly FavoriteNode[],
  nodeId: string,
  patch: {
    name?: string;
    label?: string;
    path?: string;
    parentFolderId?: string | null;
  },
): FavoriteNode[] {
  const found = findNodeById(nodes, nodeId);
  if (!found) return [...nodes];

  let updatedNode: FavoriteNode = found.node;
  if (found.node.type === 'folder') {
    const nextName = patch.name !== undefined ? patch.name.trim() || found.node.name : found.node.name;
    updatedNode = { ...found.node, name: nextName };
  } else {
    const nextPath =
      patch.path !== undefined
        ? normalizeFavoritePath(patch.path) || found.node.path
        : found.node.path;
    const nextLabel =
      patch.label !== undefined
        ? patch.label.trim() || deriveFavoriteLabel(nextPath)
        : found.node.label;
    updatedNode = { ...found.node, label: nextLabel, path: nextPath };
  }

  const targetParent =
    patch.parentFolderId !== undefined ? patch.parentFolderId : found.parentFolderId;

  if (targetParent !== found.parentFolderId) {
    if (
      found.node.type === 'folder' &&
      targetParent !== null &&
      isDescendantFolder(nodes, found.node.id, targetParent)
    ) {
      return [...nodes];
    }
    const without = removeFavoriteNode(nodes, nodeId);
    return insertIntoParent(without, targetParent, updatedNode);
  }

  const replaceInPlace = (list: readonly FavoriteNode[]): FavoriteNode[] =>
    list.map((item) => {
      if (item.id === nodeId) return updatedNode;
      if (item.type === 'folder') {
        return { ...item, children: replaceInPlace(item.children) };
      }
      return item;
    });

  return replaceInPlace(nodes);
}

export function moveFavoriteNode(
  nodes: readonly FavoriteNode[],
  sourceId: string,
  targetParentId: string | null,
  targetIndex?: number,
): FavoriteNode[] {
  const found = findNodeById(nodes, sourceId);
  if (!found) return [...nodes];

  if (
    found.node.type === 'folder' &&
    targetParentId !== null &&
    isDescendantFolder(nodes, sourceId, targetParentId)
  ) {
    return [...nodes];
  }

  let adjustedIndex = targetIndex;
  if (
    adjustedIndex !== undefined &&
    found.parentFolderId === targetParentId &&
    found.index < adjustedIndex
  ) {
    adjustedIndex -= 1;
  }

  const without = removeFavoriteNode(nodes, sourceId);
  return insertIntoParent(without, targetParentId, found.node, adjustedIndex);
}
