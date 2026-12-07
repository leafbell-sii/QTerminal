import type { EntryKind, FileColorRule } from '@/contracts/generated';

export type SortField = 'name' | 'size' | 'extension' | 'modified';
export type SortOrder = 'asc' | 'desc';

export interface BreadcrumbSegment {
  label: string;
  path: string;
}

export interface MatchedFileColor {
  ruleId: string;
  color: string;
  bold: boolean;
}

export interface RenameSelectionRange {
  start: number;
  end: number;
}

export interface ExplorerSortConfig {
  field: SortField;
  order: SortOrder;
  foldersFirst: boolean;
}

export type FileColorRules = readonly FileColorRule[];
export type ExplorerEntryKind = EntryKind;
