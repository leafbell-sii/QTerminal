export function buildIconUrl(iconKey: string, size: 16 | 24 | 32 = 16): string {
  const encodedKey = encodeURIComponent(iconKey);
  return `http://qt-icon.localhost/icon?key=${encodedKey}&size=${size}`;
}

export function buildThumbnailUrl(
  path: string,
  size: 96 | 160,
  mtimeMs: number,
  fileSize: number,
): string {
  const encodedPath = encodeURIComponent(path);
  return `http://qt-icon.localhost/thumb?path=${encodedPath}&size=${size}&mtime=${Math.trunc(mtimeMs)}&fsize=${Math.trunc(fileSize)}`;
}
