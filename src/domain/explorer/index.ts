export {
  extractDriveLetter,
  isValidExplorerDropTarget,
  resolveExplorerDropOperation,
  type DropModifiers,
  type DropOperation,
} from './dropAction';
export { DEFAULT_FILE_COLOR_RULES, matchFileColor } from './fileColor';
export {
  filterEntries,
  formatFileSize,
  formatModifiedTime,
  getRenameSelectionRange,
  parseBreadcrumbs,
  validateWindowsFilename,
} from './filename';
export { naturalCompare, sortFileEntries } from './naturalSort';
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
