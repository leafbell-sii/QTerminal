export {
  extractDriveLetter,
  getParentDirPath,
  isValidExplorerDropTarget,
  resolveCreateTargetDir,
  resolveDragTargetOutcome,
  resolveExplorerDropOperation,
  type DragTargetOutcome,
  type DropModifiers,
  type DropOperation,
} from './dropAction';
export {
  addFavorite,
  DEFAULT_FAVORITE_ENTRIES,
  deriveFavoriteLabel,
  favoritePathKey,
  findFavoriteIndexByPath,
  isPathFavorited,
  moveFavorite,
  normalizeFavoritePath,
  removeFavorite,
  updateFavorite,
} from './favorites';
export {
  adjustColorForTheme,
  DEFAULT_FILE_COLOR_RULES,
  matchFileColor,
} from './fileColor';
export {
  filterEntries,
  formatFileSize,
  formatModifiedTime,
  getRenameSelectionRange,
  parseBreadcrumbs,
  validateWindowsFilename,
} from './filename';
export {
  parseInlineMarkdown,
  parseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownListBlock,
  type MarkdownListItem,
  type MarkdownTableAlign,
} from './markdown';
export {
  applyAutoIndentNewline,
  applyShiftTabOutdent,
  applyTabIndent,
  type TextEditResult,
} from './textIndent';
export { naturalCompare, sortFileEntries } from './naturalSort';
export {
  canEditInInlineViewer,
  INLINE_EDIT_MAX_BYTES,
  INLINE_PREVIEW_MAX_BYTES,
  isMarkdownExtension,
  isRasterImageExtension,
  restoreLineEndings,
} from './previewKind';
export {
  buildFlattenedTreeRows,
  deduplicateAncestorPaths,
  normalizeWinPathKey,
  type BuildTreeRowsParams,
  type TreeRow,
} from './treeModel';
export type {
  BreadcrumbSegment,
  ExplorerEntryKind,
  ExplorerSortConfig,
  FileColorRules,
  MatchedFileColor,
  RenameSelectionRange,
  SortField,
  SortOrder,
} from './types';
