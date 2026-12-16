import { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { FileColorRule, FileEntry, ThemeMode } from '@/contracts/generated';
import {
  adjustColorForTheme,
  formatCompactModifiedTime,
  formatFileSize,
  formatModifiedTime,
  getRenameSelectionRange,
  matchFileColor,
  resolveEntryGitStatus,
  resolveFileTableDensity,
  validateWindowsFilename,
  type FileTableDensity,
  type GitStatusLookup,
  type SortField,
  type SortOrder,
  type TreeRow,
} from '@/domain/explorer';
import type { TranslationKey, Translator } from '@/shared/i18n';
import { FileIcon } from './FileIcon';

const ROW_HEIGHT_PX = 24;
const STACKED_ROW_ESTIMATE_PX = 42;
const INDENT_STEP_PX = 16;

interface FileTableProps {
  rows: readonly TreeRow[];
  selectedPaths: ReadonlySet<string>;
  checkedPaths: ReadonlySet<string>;
  allVisibleChecked: boolean;
  someVisibleChecked: boolean;
  cutPathSet: ReadonlySet<string>;
  sortField: SortField;
  sortOrder: SortOrder;
  theme: ThemeMode;
  enableFileColorCoding: boolean;
  colorRules: readonly FileColorRule[];
  renamingPath: string | null;
  focusedIndex: number;
  dropHoverFolderPath?: string | null;
  gitLookup?: GitStatusLookup | null;
  onSortChange: (field: SortField) => void;
  onToggleCheck: (path: string) => void;
  onToggleCheckAll: () => void;
  onToggleExpand: (folderPath: string) => void;
  onTogglePin: (parentPath: string, itemName: string) => void;
  onOpenInlineViewer: (entry: FileEntry) => void;
  onRowClick: (index: number, entry: FileEntry, event: React.MouseEvent) => void;
  onRowDoubleClick: (entry: FileEntry) => void;
  onRowContextMenu: (entry: FileEntry | null, event: React.MouseEvent) => void;
  onRowPointerDown?: (entry: FileEntry, event: React.PointerEvent<HTMLDivElement>) => void;
  onCommitRename: (entry: FileEntry, newName: string) => void;
  onCancelRename: () => void;
  t: Translator;
}

export function FileTable({
  rows,
  selectedPaths,
  checkedPaths,
  allVisibleChecked,
  someVisibleChecked,
  cutPathSet,
  sortField,
  sortOrder,
  theme,
  enableFileColorCoding,
  colorRules,
  renamingPath,
  focusedIndex,
  dropHoverFolderPath,
  gitLookup,
  onSortChange,
  onToggleCheck,
  onToggleCheckAll,
  onToggleExpand,
  onTogglePin,
  onOpenInlineViewer,
  onRowClick,
  onRowDoubleClick,
  onRowContextMenu,
  onRowPointerDown,
  onCommitRename,
  onCancelRename,
  t,
}: FileTableProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const headerCheckRef = useRef<HTMLInputElement | null>(null);
  const [renameDraft, setRenameDraft] = useState('');
  const [tableDensity, setTableDensity] = useState<FileTableDensity>('wide');

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const syncWidth = () => {
      const w = el.clientWidth;
      if (w > 0) {
        setTableDensity(resolveFileTableDensity(w));
      }
    };
    syncWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      syncWidth();
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  useEffect(() => {
    if (headerCheckRef.current) {
      headerCheckRef.current.indeterminate = someVisibleChecked;
    }
  }, [someVisibleChecked]);

  const isStacked = tableDensity === 'stacked';
  const isCompact = tableDensity === 'compact';

  const virtualizer = useVirtualizer({
    count: rows.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => (isStacked ? STACKED_ROW_ESTIMATE_PX : ROW_HEIGHT_PX),
    getItemKey: (index) => rows[index]?.entry.path ?? index,
    overscan: 10,
  });

  useEffect(() => {
    virtualizer.measure?.();
  }, [tableDensity, virtualizer]);

  useEffect(() => {
    if (focusedIndex >= 0 && focusedIndex < rows.length) {
      virtualizer.scrollToIndex(focusedIndex, { align: 'auto' });
    }
  }, [focusedIndex, rows.length, virtualizer]);

  useEffect(() => {
    if (!renamingPath) return;
    const row = rows.find((r) => r.entry.path === renamingPath);
    if (!row) return;
    setRenameDraft(row.entry.name);
    requestAnimationFrame(() => {
      const input = renameInputRef.current;
      if (!input) return;
      input.focus();
      const range = getRenameSelectionRange(row.entry.name, row.entry.kind);
      input.setSelectionRange(range.start, range.end);
    });
  }, [renamingPath, rows]);

  const sortIndicator = (field: SortField) => {
    if (sortField !== field) return '';
    return sortOrder === 'asc' ? '▲' : '▼';
  };

  return (
    <>
      <div
        className={`qt-explorer-table-header qt-explorer-table-header--${tableDensity}`}
      >
        <div className="qt-explorer-check-cell">
          <input
            ref={headerCheckRef}
            type="checkbox"
            className="qt-explorer-checkbox"
            checked={allVisibleChecked}
            onChange={onToggleCheckAll}
            title={t('explorer.checkAll')}
            aria-label={t('explorer.checkAll')}
          />
        </div>
        <button
          type="button"
          className="qt-explorer-col-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSortChange('name')}
        >
          <span>{t('explorer.colName')}</span>
          <span>{sortIndicator('name')}</span>
        </button>
        <button
          type="button"
          className="qt-explorer-col-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSortChange('extension')}
        >
          <span>{t('explorer.colExt')}</span>
          <span>{sortIndicator('extension')}</span>
        </button>
        <button
          type="button"
          className="qt-explorer-col-btn qt-explorer-col-btn--right"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSortChange('size')}
        >
          <span>{sortIndicator('size')}</span>
          <span>{t('explorer.colSize')}</span>
        </button>
        <button
          type="button"
          className="qt-explorer-col-btn qt-explorer-col-btn--right"
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => onSortChange('modified')}
        >
          <span>{sortIndicator('modified')}</span>
          <span>{t('explorer.colModified')}</span>
        </button>
      </div>

      <div
        ref={scrollRef}
        className="qt-explorer-viewport"
        onContextMenu={(e) => {
          if (!(e.target instanceof HTMLElement && e.target.closest('.qt-explorer-row'))) {
            onRowContextMenu(null, e);
          }
        }}
      >
        {rows.length === 0 ? (
          <div className="qt-explorer-empty">{t('explorer.emptyDir')}</div>
        ) : (
          <div
            style={{
              height: `${virtualizer.getTotalSize()}px`,
              width: '100%',
              position: 'relative',
            }}
          >
            {virtualizer.getVirtualItems().map((vRow) => {
              const row = rows[vRow.index];
              if (!row) return null;
              const { entry, depth, parentPath, isExpanded, isLoading, isPinned } = row;
              const isSelected = selectedPaths.has(entry.path);
              const isChecked = checkedPaths.has(entry.path);
              const isCut = cutPathSet.has(entry.path.toLowerCase());
              const isRenaming = renamingPath === entry.path;
              const isDir = entry.kind === 'directory';
              const colorMatch = enableFileColorCoding
                ? matchFileColor(entry, colorRules)
                : null;
              const resolvedColor = colorMatch
                ? adjustColorForTheme(colorMatch.color, theme)
                : undefined;
              const renameErr = isRenaming ? validateWindowsFilename(renameDraft) : null;

              const isDropTarget =
                isDir &&
                Boolean(dropHoverFolderPath) &&
                dropHoverFolderPath!.toLowerCase() === entry.path.toLowerCase();

              const isFocusedRow = vRow.index === focusedIndex;
              const gitStatus = resolveEntryGitStatus(gitLookup, entry.path, entry.kind);
              const gitTooltip = gitStatus
                ? gitStatus.isFolderAggregate
                  ? t('git.folderChanged', {
                      status: t(`git.status.${gitStatus.status}` as TranslationKey),
                    })
                  : t(`git.status.${gitStatus.status}` as TranslationKey)
                : undefined;

              const rowClasses = [
                'qt-explorer-row',
                `qt-explorer-row--${tableDensity}`,
                isPinned ? 'qt-explorer-row--pinned' : '',
                isSelected ? 'qt-explorer-row--selected' : '',
                isFocusedRow ? 'qt-explorer-row--focused' : '',
                isChecked ? 'qt-explorer-row--checked' : '',
                isCut ? 'qt-explorer-row--cut' : '',
                entry.isHidden ? 'qt-explorer-row--hidden' : '',
                gitStatus?.isIgnored ? 'qt-explorer-row--git-ignored' : '',
                isDropTarget ? 'qt-explorer-row--drop-target' : '',
              ]
                .filter(Boolean)
                .join(' ');

              const extText = isDir ? 'DIR' : entry.extension.toUpperCase();
              const sizeText = formatFileSize(entry.sizeBytes, entry.kind);
              const modifiedText =
                isCompact || isStacked
                  ? formatCompactModifiedTime(entry.modifiedMs)
                  : formatModifiedTime(entry.modifiedMs);

              return (
                <div
                  key={entry.path}
                  ref={isStacked ? virtualizer.measureElement : undefined}
                  data-index={vRow.index}
                  className={rowClasses}
                  style={{ transform: `translateY(${vRow.start}px)` }}
                  data-folder-path={isDir ? entry.path : undefined}
                  onPointerDown={(e) => {
                    if (!isRenaming) onRowPointerDown?.(entry, e);
                  }}
                  onClick={(e) => onRowClick(vRow.index, entry, e)}
                  onDoubleClick={() => onRowDoubleClick(entry)}
                  onContextMenu={(e) => onRowContextMenu(entry, e)}
                >
                  <div
                    className="qt-explorer-check-cell"
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={(e) => e.stopPropagation()}
                    onDoubleClick={(e) => e.stopPropagation()}
                  >
                    <input
                      type="checkbox"
                      className="qt-explorer-checkbox"
                      checked={isChecked}
                      onChange={() => onToggleCheck(entry.path)}
                      aria-label={entry.name}
                    />
                  </div>

                  <div className="qt-explorer-cell-name">
                    {depth > 0 && (
                      <span
                        className="qt-explorer-indent"
                        style={{ width: `${depth * INDENT_STEP_PX}px` }}
                        aria-hidden="true"
                      >
                        {Array.from({ length: depth }, (_, i) => (
                          <span
                            key={i}
                            className="qt-explorer-guide"
                            style={{ left: `${i * INDENT_STEP_PX + 7}px` }}
                          />
                        ))}
                      </span>
                    )}

                    {isDir ? (
                      <button
                        type="button"
                        className={`qt-explorer-chevron ${
                          isExpanded ? 'qt-explorer-chevron--open' : ''
                        }`}
                        title={isExpanded ? t('explorer.collapseFolder') : t('explorer.expandFolder')}
                        aria-label={
                          isExpanded ? t('explorer.collapseFolder') : t('explorer.expandFolder')
                        }
                        onMouseDown={(e) => e.preventDefault()}
                        onPointerDown={(e) => e.stopPropagation()}
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleExpand(entry.path);
                        }}
                        onDoubleClick={(e) => e.stopPropagation()}
                      >
                        {isLoading ? '⋯' : isExpanded ? '▾' : '▸'}
                      </button>
                    ) : (
                      <span className="qt-explorer-chevron-spacer" aria-hidden="true" />
                    )}

                    <FileIcon entry={entry} isExpanded={isExpanded} />

                    {isRenaming ? (
                      <div className="qt-explorer-rename-wrap">
                        <input
                          ref={renameInputRef}
                          className={`qt-explorer-rename-input ${renameErr ? 'qt-explorer-rename-input--error' : ''}`}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => e.stopPropagation()}
                          onDoubleClick={(e) => e.stopPropagation()}
                          onBlur={() => {
                            if (!renameErr && renameDraft.trim() !== entry.name) {
                              onCommitRename(entry, renameDraft.trim());
                            } else {
                              onCancelRename();
                            }
                          }}
                          onKeyDown={(e) => {
                            e.stopPropagation();
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              if (!renameErr) {
                                onCommitRename(entry, renameDraft.trim());
                              }
                            } else if (e.key === 'Escape') {
                              e.preventDefault();
                              onCancelRename();
                            }
                          }}
                        />
                        {renameErr && (
                          <span className="qt-explorer-rename-error">
                            {t(renameErr as TranslationKey)}
                          </span>
                        )}
                      </div>
                    ) : (
                      <>
                        <span
                          className="qt-explorer-name-text"
                          style={
                            resolvedColor
                              ? {
                                  color: resolvedColor,
                                  fontWeight: colorMatch?.bold ? 600 : 400,
                                }
                              : undefined
                          }
                          title={entry.name}
                        >
                          {entry.name}
                        </span>
                        <button
                          type="button"
                          className={`qt-explorer-pin-btn ${
                            isPinned ? 'qt-explorer-pin-btn--active' : ''
                          }`}
                          title={isPinned ? t('explorer.unpinItemHint') : t('explorer.pinItemHint')}
                          aria-label={
                            isPinned ? t('explorer.unpinItemHint') : t('explorer.pinItemHint')
                          }
                          aria-pressed={isPinned}
                          onMouseDown={(e) => e.preventDefault()}
                          onPointerDown={(e) => e.stopPropagation()}
                          onClick={(e) => {
                            e.stopPropagation();
                            onTogglePin(parentPath, entry.name);
                          }}
                          onDoubleClick={(e) => e.stopPropagation()}
                        >
                          📌
                        </button>
                        {!isDir && (
                          <button
                            type="button"
                            className="qt-explorer-preview-btn"
                            title={t('explorer.openInlineViewerHint')}
                            aria-label={t('explorer.openInlineViewerHint')}
                            onPointerDown={(e) => e.stopPropagation()}
                            onClick={(e) => {
                              e.stopPropagation();
                              onOpenInlineViewer(entry);
                            }}
                            onDoubleClick={(e) => e.stopPropagation()}
                          >
                            👁
                          </button>
                        )}
                        {gitStatus && !gitStatus.isIgnored && gitStatus.badgeCode && (
                          <span
                            className={`qt-git-badge qt-git-badge--${gitStatus.status} ${
                              gitStatus.isFolderAggregate ? 'qt-git-badge--folder' : ''
                            }`}
                            title={gitTooltip}
                            aria-label={gitTooltip}
                          >
                            {gitStatus.isFolderAggregate ? '●' : gitStatus.badgeCode}
                          </span>
                        )}
                      </>
                    )}
                  </div>

                  {isStacked ? (
                    <div className="qt-explorer-stacked-meta">
                      {extText && (
                        <span
                          className="qt-explorer-stacked-meta__item"
                          style={resolvedColor ? { color: resolvedColor, opacity: 0.9 } : undefined}
                        >
                          {extText}
                        </span>
                      )}
                      {sizeText && (
                        <span className="qt-explorer-stacked-meta__item">{sizeText}</span>
                      )}
                      {modifiedText && (
                        <span className="qt-explorer-stacked-meta__item">{modifiedText}</span>
                      )}
                    </div>
                  ) : (
                    <>
                      <div
                        className="qt-explorer-cell-muted"
                        style={resolvedColor ? { color: resolvedColor, opacity: 0.85 } : undefined}
                      >
                        {extText}
                      </div>
                      <div className="qt-explorer-cell-muted qt-explorer-cell-right">
                        {sizeText}
                      </div>
                      <div className="qt-explorer-cell-muted qt-explorer-cell-right">
                        {modifiedText}
                      </div>
                    </>
                  )}
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
