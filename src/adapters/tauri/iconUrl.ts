export function buildIconUrl(iconKey: string, size: 16 | 24 | 32 = 16): string {
  const encodedKey = encodeURIComponent(iconKey);
  return `http://qt-icon.localhost/icon?key=${encodedKey}&size=${size}`;
}
