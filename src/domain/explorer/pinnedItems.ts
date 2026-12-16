export type PinnedItemsByDir = Record<string, string[]>;

export function normalizePinnedDirKey(dirPath: string): string {
  return dirPath.replace(/[\\/]+$/, '').toLowerCase();
}

function splitParentAndName(fullPath: string): { parentDir: string; name: string } | null {
  const trimmed = fullPath.replace(/[\\/]+$/, '');
  const idx = Math.max(trimmed.lastIndexOf('\\'), trimmed.lastIndexOf('/'));
  if (idx < 0) return null;
  const parentDir = trimmed.slice(0, idx);
  const name = trimmed.slice(idx + 1);
  if (!name) return null;
  return { parentDir, name };
}

export function getPinnedNameSetForDir(
  map: PinnedItemsByDir | undefined,
  dirPath: string,
): ReadonlySet<string> {
  if (!map) return new Set<string>();
  const list = map[normalizePinnedDirKey(dirPath)];
  if (!list || list.length === 0) return new Set<string>();
  return new Set(list.map((name) => name.toLowerCase()));
}

export function isItemPinned(
  map: PinnedItemsByDir | undefined,
  parentPath: string,
  itemName: string,
): boolean {
  if (!map || !itemName) return false;
  const list = map[normalizePinnedDirKey(parentPath)];
  if (!list || list.length === 0) return false;
  const target = itemName.toLowerCase();
  return list.some((n) => n.toLowerCase() === target);
}

export function togglePinnedItem(
  map: PinnedItemsByDir,
  parentPath: string,
  itemName: string,
): PinnedItemsByDir {
  const trimmedName = itemName.trim();
  if (!trimmedName) return map;

  const dirKey = normalizePinnedDirKey(parentPath);
  const targetLower = trimmedName.toLowerCase();
  const existing = map[dirKey] ?? [];
  const hasItem = existing.some((n) => n.toLowerCase() === targetLower);

  const next: PinnedItemsByDir = { ...map };
  if (hasItem) {
    const filtered = existing.filter((n) => n.toLowerCase() !== targetLower);
    if (filtered.length === 0) {
      delete next[dirKey];
    } else {
      next[dirKey] = filtered;
    }
  } else {
    next[dirKey] = [...existing, trimmedName];
  }
  return next;
}

/**
 * Batch toggle for single or multi-selected items:
 * if every item in the batch is already pinned -> unpin all;
 * otherwise -> pin all unpinned items in the batch.
 */
export function togglePinnedItemsBatch(
  map: PinnedItemsByDir,
  items: ReadonlyArray<{ parentPath: string; name: string }>,
): PinnedItemsByDir {
  const valid = items.filter((item) => item.name.trim().length > 0);
  if (valid.length === 0) return map;

  const allPinned = valid.every((item) => isItemPinned(map, item.parentPath, item.name));
  const next: PinnedItemsByDir = { ...map };

  for (const item of valid) {
    const dirKey = normalizePinnedDirKey(item.parentPath);
    const targetLower = item.name.trim().toLowerCase();
    const existing = next[dirKey] ?? [];

    if (allPinned) {
      const filtered = existing.filter((n) => n.toLowerCase() !== targetLower);
      if (filtered.length === 0) {
        delete next[dirKey];
      } else {
        next[dirKey] = filtered;
      }
    } else if (!existing.some((n) => n.toLowerCase() === targetLower)) {
      next[dirKey] = [...existing, item.name.trim()];
    }
  }

  return next;
}

function replaceDirPrefix(dirKey: string, oldPrefix: string, newPrefix: string): string | null {
  if (dirKey === oldPrefix) return newPrefix;
  if (dirKey.startsWith(`${oldPrefix}\\`) || dirKey.startsWith(`${oldPrefix}/`)) {
    return `${newPrefix}${dirKey.slice(oldPrefix.length)}`;
  }
  return null;
}

export function syncPinnedOnRename(
  map: PinnedItemsByDir,
  oldFullPath: string,
  newName: string,
): PinnedItemsByDir {
  const trimmedNew = newName.trim();
  const parsed = splitParentAndName(oldFullPath);
  if (!parsed || !trimmedNew) return map;

  const dirKey = normalizePinnedDirKey(parsed.parentDir);
  const oldNameLower = parsed.name.toLowerCase();
  const oldPrefix = normalizePinnedDirKey(oldFullPath);
  const newPrefix = normalizePinnedDirKey(`${parsed.parentDir}\\${trimmedNew}`);

  let changed = false;
  const next: PinnedItemsByDir = {};

  for (const [key, list] of Object.entries(map)) {
    let targetKey = key;
    const remapped = replaceDirPrefix(key, oldPrefix, newPrefix);
    if (remapped !== null && remapped !== key) {
      targetKey = remapped;
      changed = true;
    }

    let nextList = list;
    if (key === dirKey && list.some((n) => n.toLowerCase() === oldNameLower)) {
      const dedup = new Set<string>();
      nextList = [];
      for (const n of list) {
        const val = n.toLowerCase() === oldNameLower ? trimmedNew : n;
        const lower = val.toLowerCase();
        if (!dedup.has(lower)) {
          dedup.add(lower);
          nextList.push(val);
        }
      }
      changed = true;
    }

    if (nextList.length > 0) {
      next[targetKey] = nextList;
    }
  }

  return changed ? next : map;
}

export function syncPinnedOnMove(
  map: PinnedItemsByDir,
  sourcePaths: readonly string[],
  destDir: string,
): PinnedItemsByDir {
  if (sourcePaths.length === 0) return map;
  const destDirKey = normalizePinnedDirKey(destDir);
  let current = map;
  let anyChanged = false;

  for (const srcPath of sourcePaths) {
    const parsed = splitParentAndName(srcPath);
    if (!parsed) continue;
    const srcDirKey = normalizePinnedDirKey(parsed.parentDir);
    if (srcDirKey === destDirKey) continue;

    const srcNameLower = parsed.name.toLowerCase();
    const oldPrefix = normalizePinnedDirKey(srcPath);
    const newPrefix = normalizePinnedDirKey(`${destDir.replace(/[\\/]+$/, '')}\\${parsed.name}`);

    const next: PinnedItemsByDir = {};
    let movedPin = false;
    let stepChanged = false;

    for (const [key, list] of Object.entries(current)) {
      const remapped = replaceDirPrefix(key, oldPrefix, newPrefix);
      if (remapped !== null && remapped !== key) {
        next[remapped] = list;
        stepChanged = true;
        continue;
      }

      if (key === srcDirKey && list.some((n) => n.toLowerCase() === srcNameLower)) {
        movedPin = true;
        stepChanged = true;
        const remaining = list.filter((n) => n.toLowerCase() !== srcNameLower);
        if (remaining.length > 0) {
          next[key] = remaining;
        }
      } else {
        next[key] = list;
      }
    }

    if (movedPin) {
      const destList = next[destDirKey] ?? [];
      if (!destList.some((n) => n.toLowerCase() === srcNameLower)) {
        next[destDirKey] = [...destList, parsed.name];
      }
    }

    if (stepChanged) {
      current = next;
      anyChanged = true;
    }
  }

  return anyChanged ? current : map;
}

export function syncPinnedOnDelete(
  map: PinnedItemsByDir,
  deletedPaths: readonly string[],
): PinnedItemsByDir {
  if (deletedPaths.length === 0) return map;
  let current = map;
  let anyChanged = false;

  for (const delPath of deletedPaths) {
    const parsed = splitParentAndName(delPath);
    const delPrefix = normalizePinnedDirKey(delPath);
    const parentKey = parsed ? normalizePinnedDirKey(parsed.parentDir) : null;
    const nameLower = parsed ? parsed.name.toLowerCase() : null;

    const next: PinnedItemsByDir = {};
    let stepChanged = false;

    for (const [key, list] of Object.entries(current)) {
      if (
        key === delPrefix ||
        key.startsWith(`${delPrefix}\\`) ||
        key.startsWith(`${delPrefix}/`)
      ) {
        stepChanged = true;
        continue;
      }

      if (parentKey && nameLower && key === parentKey && list.some((n) => n.toLowerCase() === nameLower)) {
        stepChanged = true;
        const remaining = list.filter((n) => n.toLowerCase() !== nameLower);
        if (remaining.length > 0) {
          next[key] = remaining;
        }
      } else {
        next[key] = list;
      }
    }

    if (stepChanged) {
      current = next;
      anyChanged = true;
    }
  }

  return anyChanged ? current : map;
}
