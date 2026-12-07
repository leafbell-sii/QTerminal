/**
 * Decodes a Base64-encoded UTF-8 byte stream into a Uint8Array so xterm.js can
 * consume raw bytes without JS UTF-16 string corruption.
 */
export function decodeBase64ToBytes(base64: string): Uint8Array {
  if (!base64) {
    return new Uint8Array(0);
  }
  const binary = atob(base64);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}
