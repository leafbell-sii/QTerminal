export type DropOperation = 'copy' | 'move';

export interface DropModifiers {
  ctrlKey: boolean;
  shiftKey: boolean;
}

export function extractDriveLetter(winPath: string): string | null {
  const trimmed = winPath.trim();
  if (trimmed.length >= 2 && /^[a-zA-Z]:/.test(trimmed)) {
    return trimmed[0]?.toUpperCase() ?? null;
  }
  return null;
}

function normalizePathKey(winPath: string): string {
  const normalized = winPath.trim().replace(/\//g, '\\').replace(/\\+$/, '');
  return normalized.toLowerCase();
}

function getParentDirKey(winPath: string): string {
  const key = normalizePathKey(winPath);
  const idx = key.lastIndexOf('\\');
  if (idx <= 2 && /^[a-z]:/.test(key)) {
    return `${key.slice(0, 2)}\\`;
  }
  return idx > 0 ? key.slice(0, idx) : key;
}

/**
 * Resolves the default Explorer -> Explorer drop operation:
 * - Ctrl held -> force copy
 * - Shift held -> force move
 * - Same drive -> move; cross drive or UNC -> copy
 */
export function resolveExplorerDropOperation(
  sourcePaths: readonly string[],
  destDir: string,
  modifiers: DropModifiers,
): DropOperation {
  if (modifiers.ctrlKey) return 'copy';
  if (modifiers.shiftKey) return 'move';

  const destDrive = extractDriveLetter(destDir);
  if (!destDrive || sourcePaths.length === 0) {
    return 'copy';
  }

  const allSameDrive = sourcePaths.every((src) => extractDriveLetter(src) === destDrive);
  return allSameDrive ? 'move' : 'copy';
}

/**
 * Prevents dropping an item onto itself, into its own descendant, or moving into its own parent.
 */
export function isValidExplorerDropTarget(
  sourcePaths: readonly string[],
  destDir: string,
  operation: DropOperation,
): boolean {
  if (sourcePaths.length === 0) return false;
  const destKey = normalizePathKey(destDir);
  if (!destKey) return false;

  for (const src of sourcePaths) {
    const srcKey = normalizePathKey(src);
    if (!srcKey) continue;
    if (srcKey === destKey) return false;
    if (destKey.startsWith(`${srcKey}\\`)) return false;
    if (operation === 'move' && getParentDirKey(src) === destKey) return false;
  }
  return true;
}
