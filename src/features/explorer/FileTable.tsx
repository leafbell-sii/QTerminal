import { useEffect, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { FileColorRule, FileEntry } from '@/contracts/generated';
import {
  formatFileSize,
  formatModifiedTime,
  getRenameSelectionRange,
  matchFileColor,
  validateWindowsFilename,
  type SortField,
  type SortOrder,
} from '@/domain/explorer';
import type { TranslationKey, Translator } from '@/shared/i18n';

const ROW_HEIGHT_PX = 24;

interface FileTableProps {
  entries: readonly FileEntry[];
  selectedPaths: ReadonlySet<string>;
  cutPathSet: ReadonlySet<string>;
  sortField: SortField;
  sortOrder: SortOrder;
  enableFileColorCoding: boolean;
  colorRules: readonly FileColorRule[];
  renamingPath: string | null;
  focusedIndex: number;
  isLiveBackend: boolean;
  getIconUrl: (iconKey: string) => string;
  onSortChange: (field: SortField) => void;
  onRowClick: (index: number, entry: FileEntry, event: React.MouseEvent) => void;
  onRowDoubleClick: (entry: FileEntry) => void;
  onRowContextMenu: (entry: FileEntry | null, event: React.MouseEvent) => void;
  onRowDragStart?: (entry: FileEntry, event: React.DragEvent<HTMLDivElement>) => void;
  onRowDragEnd?: () => void;
  onFolderDrop?: (folderPath: string, event: React.DragEvent<HTMLDivElement>) => void;
  onCommitRename: (entry: FileEntry, newName: string) => void;
  onCancelRename: () => void;
  t: Translator;
}

export function FileTable({
  entries,
  selectedPaths,
  cutPathSet,
  sortField,
  sortOrder,
  enableFileColorCoding,
  colorRules,
  renamingPath,
  focusedIndex,
  isLiveBackend,
  getIconUrl,
  onSortChange,
  onRowClick,
  onRowDoubleClick,
  onRowContextMenu,
  onRowDragStart,
  onRowDragEnd,
  onFolderDrop,
  onCommitRename,
  onCancelRename,
  t,
}: FileTableProps) {
  const scrollRef = useRef<HTMLDivElement | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);
  const [renameDraft, setRenameDraft] = useState('');

  const virtualizer = useVirtualizer({
    count: entries.length,
    getScrollElement: () => scrollRef.current,
    estimateSize: () => ROW_HEIGHT_PX,
    overscan: 10,
  });

  useEffect(() => {
    if (focusedIndex >= 0 && focusedIndex < entries.length) {
      virtualizer.scrollToIndex(focusedIndex, { align: 'auto' });
    }
  }, [focusedIndex, entries.length, virtualizer]);

  useEffect(() => {
    if (!renamingPath) return;
    const entry = entries.find((e) => e.path === renamingPath);
    if (!entry) return;
    setRenameDraft(entry.name);
    requestAnimationFrame(() => {
      const input = renameInputRef.current;
      if (!input) return;
      input.focus();
      const range = getRenameSelectionRange(entry.name, entry.kind);
      input.setSelectionRange(range.start, range.end);
    });
  }, [renamingPath, entries]);

  const sortIndicator = (field: SortField) => {
    if (sortField !== field) return '';
    return sortOrder === 'asc' ? '▲' : '▼';
  };

  return (
    <>
      <div className="qt-explorer-table-header">
        <button
          type="button"
          className="qt-explorer-col-btn"
          onClick={() => onSortChange('name')}
        >
          <span>{t('explorer.colName')}</span>
          <span>{sortIndicator('name')}</span>
        </button>
        <button
          type="button"
          className="qt-explorer-col-btn"
          onClick={() => onSortChange('extension')}
        >
          <span>{t('explorer.colExt')}</span>
          <span>{sortIndicator('extension')}</span>
        </button>
        <button
          type="button"
          className="qt-explorer-col-btn qt-explorer-col-btn--right"
          onClick={() => onSortChange('size')}
        >
          <span>{sortIndicator('size')}</span>
          <span>{t('explorer.colSize')}</span>
        </button>
        <button
          type="button"
          className="qt-explorer-col-btn qt-explorer-col-btn--right"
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
          if (e.target === e.currentTarget) {
            onRowContextMenu(null, e);
          }
        }}
      >
        {entries.length === 0 ? (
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
              const entry = entries[vRow.index];
              if (!entry) return null;
              const isSelected = selectedPaths.has(entry.path);
              const isCut = cutPathSet.has(entry.path.toLowerCase());
              const isRenaming = renamingPath === entry.path;
              const colorMatch = enableFileColorCoding
                ? matchFileColor(entry, colorRules)
                : null;
              const renameErr = isRenaming ? validateWindowsFilename(renameDraft) : null;

              const rowClasses = [
                'qt-explorer-row',
                isSelected ? 'qt-explorer-row--selected' : '',
                isCut ? 'qt-explorer-row--cut' : '',
                entry.isHidden ? 'qt-explorer-row--hidden' : '',
              ]
                .filter(Boolean)
                .join(' ');

              return (
                <div
                  key={entry.path}
                  className={rowClasses}
                  style={{ transform: `translateY(${vRow.start}px)` }}
                  data-folder-path={entry.kind === 'directory' ? entry.path : undefined}
                  draggable={!isRenaming}
                  onDragStart={(e) => onRowDragStart?.(entry, e)}
                  onDragEnd={() => onRowDragEnd?.()}
                  onDragOver={(e) => {
                    if (entry.kind === 'directory') {
                      e.preventDefault();
                      e.stopPropagation();
                    }
                  }}
                  onDrop={(e) => {
                    if (entry.kind === 'directory' && onFolderDrop) {
                      e.preventDefault();
                      e.stopPropagation();
                      onFolderDrop(entry.path, e);
                    }
                  }}
                  onClick={(e) => onRowClick(vRow.index, entry, e)}
                  onDoubleClick={() => onRowDoubleClick(entry)}
                  onContextMenu={(e) => onRowContextMenu(entry, e)}
                >
                  <div className="qt-explorer-cell-name">
                    {isLiveBackend ? (
                      <img
                        className="qt-explorer-icon"
                        src={getIconUrl(entry.iconKey)}
                        alt=""
                        loading="lazy"
                        draggable={false}
                      />
                    ) : (
                      <span className="qt-explorer-icon-fallback">
                        {entry.kind === 'directory' ? '📁' : '📄'}
                      </span>
                    )}

                    {isRenaming ? (
                      <div className="qt-explorer-rename-wrap">
                        <input
                          ref={renameInputRef}
                          className={`qt-explorer-rename-input ${renameErr ? 'qt-explorer-rename-input--error' : ''}`}
                          value={renameDraft}
                          onChange={(e) => setRenameDraft(e.target.value)}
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
                      <span
                        className="qt-explorer-name-text"
                        style={
                          colorMatch
                            ? {
                                color: colorMatch.color,
                                fontWeight: colorMatch.bold ? 600 : 400,
                              }
                            : undefined
                        }
                        title={entry.name}
                      >
                        {entry.name}
                      </span>
                    )}
                  </div>

                  <div className="qt-explorer-cell-muted">
                    {entry.kind === 'directory' ? 'DIR' : entry.extension.toUpperCase()}
                  </div>
                  <div className="qt-explorer-cell-muted qt-explorer-cell-right">
                    {formatFileSize(entry.sizeBytes, entry.kind)}
                  </div>
                  <div className="qt-explorer-cell-muted qt-explorer-cell-right">
                    {formatModifiedTime(entry.modifiedMs)}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>
    </>
  );
}
