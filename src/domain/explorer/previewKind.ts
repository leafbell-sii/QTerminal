export const INLINE_EDIT_MAX_BYTES = 512 * 1024;
export const INLINE_PREVIEW_MAX_BYTES = 2 * 1024 * 1024;

const MARKDOWN_EXTENSIONS = new Set(['md', 'mdx', 'markdown']);

const IMAGE_EXTENSIONS = new Set(['png', 'jpg', 'jpeg', 'gif', 'webp', 'bmp', 'ico']);

export function isMarkdownExtension(ext: string): boolean {
  return MARKDOWN_EXTENSIONS.has(ext.toLowerCase());
}

export function isRasterImageExtension(ext: string): boolean {
  return IMAGE_EXTENSIONS.has(ext.toLowerCase());
}

export function canEditInInlineViewer(sizeBytes: number, isReadOnly: boolean): boolean {
  return !isReadOnly && sizeBytes <= INLINE_EDIT_MAX_BYTES;
}

export function restoreLineEndings(content: string, lineEnding: string): string {
  if (lineEnding === 'CRLF') {
    return content.replace(/\r?\n/g, '\r\n');
  }
  return content;
}
