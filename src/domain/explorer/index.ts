export {
  FILE_TABLE_COMPACT_MIN_PX,
  FILE_TABLE_WIDE_MIN_PX,
  formatCompactModifiedTime,
  resolveFileTableDensity,
  type FileTableDensity,
} from './compactFormat';
export {
  DIR_PREFERENCES_MAX_ENTRIES,
  normalizeDirPreferenceKey,
  pruneDirPreferencesOnDelete,
  remapDirPreferencesOnMove,
  remapDirPreferencesOnRename,
  resolveSortForDir,
  resolveViewModeForDir,
  toDomainSortField,
  toDomainSortOrder,
  toProtocolSortField,
  upsertDirPreferenceLru,
  type ResolvedDirSort,
  type SortByDirMap,
  type ViewModeByDirMap,
} from './dirPreferences';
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
  addFolder,
  collectAllFolderIds,
  collectFolderOptions,
  createFavoriteId,
  DEFAULT_FAVORITE_NODES,
  deriveFavoriteLabel,
  favoritePathKey,
  filterFavoriteTree,
  findBookmarkByPath,
  findNodeById,
  isDescendantFolder,
  isPathFavorited,
  moveFavoriteNode,
  normalizeFavoritePath,
  removeBookmarkByPath,
  removeFavoriteNode,
  updateFavoriteNode,
  upsertBookmark,
  type FavoriteBookmarkNode,
  type FavoriteFolderNode,
  type FolderOption,
  type FoundBookmark,
  type FoundNode,
} from './favoriteTree';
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
  buildGitStatusLookup,
  gitStatusBadgeCode,
  resolveEntryGitStatus,
  type GitStatusEntryInfo,
  type GitStatusLookup,
  type ResolvedGitStatus,
} from './gitStatus';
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
  computeGridColumns,
  moveGridIndex,
  type GridNavKey,
} from './gridNavigation';
export {
  findTextMatches,
  MAX_SEARCH_MATCHES,
  splitTextWithSearchHighlights,
  stepMatchIndex,
  type HighlightSegment,
  type TextMatch,
  type TextSearchResult,
} from './textSearch';
export {
  applyAutoIndentNewline,
  applyShiftTabOutdent,
  applyTabIndent,
  type TextEditResult,
} from './textIndent';
export { naturalCompare, sortFileEntries, type SortPinOptions } from './naturalSort';
export {
  getPinnedNameSetForDir,
  isItemPinned,
  normalizePinnedDirKey,
  syncPinnedOnDelete,
  syncPinnedOnMove,
  syncPinnedOnRename,
  togglePinnedItem,
  togglePinnedItemsBatch,
  type PinnedItemsByDir,
} from './pinnedItems';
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
