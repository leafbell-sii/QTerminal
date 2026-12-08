import type { FavoriteEntry } from '@/contracts/generated';

export const DEFAULT_FAVORITE_ENTRIES: readonly FavoriteEntry[] = [
  { label: 'Desktop', path: '%USERPROFILE%\\Desktop' },
  { label: 'Downloads', path: '%USERPROFILE%\\Downloads' },
];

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

export function findFavoriteIndexByPath(
  favorites: readonly FavoriteEntry[],
  targetPath: string,
): number {
  const targetKey = favoritePathKey(targetPath);
  if (!targetKey) return -1;
  return favorites.findIndex((fav) => favoritePathKey(fav.path) === targetKey);
}

export function isPathFavorited(
  favorites: readonly FavoriteEntry[],
  targetPath: string,
): boolean {
  return findFavoriteIndexByPath(favorites, targetPath) >= 0;
}

export function addFavorite(
  favorites: readonly FavoriteEntry[],
  entry: FavoriteEntry,
): FavoriteEntry[] {
  const path = normalizeFavoritePath(entry.path);
  if (!path) return [...favorites];
  const label = entry.label.trim() || deriveFavoriteLabel(path);
  const existingIdx = findFavoriteIndexByPath(favorites, path);
  if (existingIdx >= 0) {
    return favorites.map((item, idx) => (idx === existingIdx ? { label, path } : item));
  }
  return [...favorites, { label, path }];
}

export function updateFavorite(
  favorites: readonly FavoriteEntry[],
  index: number,
  entry: FavoriteEntry,
): FavoriteEntry[] {
  if (index < 0 || index >= favorites.length) return [...favorites];
  const path = normalizeFavoritePath(entry.path);
  if (!path) return [...favorites];
  const label = entry.label.trim() || deriveFavoriteLabel(path);
  const key = favoritePathKey(path);
  const next: FavoriteEntry[] = [];
  for (let i = 0; i < favorites.length; i += 1) {
    if (i === index) {
      next.push({ label, path });
      continue;
    }
    const item = favorites[i];
    if (item && favoritePathKey(item.path) !== key) {
      next.push(item);
    }
  }
  return next;
}

export function removeFavorite(
  favorites: readonly FavoriteEntry[],
  index: number,
): FavoriteEntry[] {
  if (index < 0 || index >= favorites.length) return [...favorites];
  return favorites.filter((_, i) => i !== index);
}

export function moveFavorite(
  favorites: readonly FavoriteEntry[],
  fromIndex: number,
  toIndex: number,
): FavoriteEntry[] {
  if (
    fromIndex < 0 ||
    fromIndex >= favorites.length ||
    toIndex < 0 ||
    toIndex >= favorites.length ||
    fromIndex === toIndex
  ) {
    return [...favorites];
  }
  const next = [...favorites];
  const [moved] = next.splice(fromIndex, 1);
  if (moved) {
    next.splice(toIndex, 0, moved);
  }
  return next;
}
