import { useEffect, useMemo, useRef, useState } from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import type { BackendApi } from '@/contracts/backendApi';
import type { ExplorerViewMode, FileColorRule, FileEntry } from '@/contracts/generated';
import {
  computeGridColumns,
  resolveEntryGitStatus,
  type GitStatusLookup,
  type TreeRow,
} from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';
import type { ThemeMode } from '@/stores/settingsStore';
import { FileThumbnailTile } from './FileThumbnailTile';
import './file-grid.css';

interface FileGridProps {
  rows: readonly TreeRow[];
  viewMode: Exclude<ExplorerViewMode, 'details'>;
  api: BackendApi;
  isLiveBackend: boolean;
  selectedPaths: ReadonlySet<string>;
  checkedPaths: ReadonlySet<string>;
  cutPathSet: ReadonlySet<string>;
  theme: ThemeMode;
  enableFileColorCoding: boolean;
  colorRules: readonly FileColorRule[];
  renamingPath: string | null;
  focusedIndex: number;
  dropHoverFolderPath?: string | null;
  gitLookup?: GitStatusLookup | null;
  onColumnsChange?: (columns: number) => void;
  onToggleCheck: (path: string) => void;
  onTogglePin: (parentPath: string, itemName: string) => void;
  onRowClick: (index: number, entry: FileEntry, event: React.MouseEvent) => void;
  onRowDoubleClick: (entry: FileEntry) => void;
  onRowPointerDown?: (entry: FileEntry, event: React.PointerEvent<HTMLDivElement>) => void;
  onRowContextMenu: (entry: FileEntry | null, event: React.MouseEvent) => void;
  onCommitRename: (entry: FileEntry, newName: string) => void;
  onCancelRename: () => void;
  t: Translator;
}

const GAP_PX = 8;
const PADDING_H_PX = 16;

export function FileGrid({
  rows,
  viewMode,
  api,
  isLiveBackend,
  selectedPaths,
  checkedPaths,
  cutPathSet,
  theme,
  enableFileColorCoding,
  colorRules,
  renamingPath,
  focusedIndex,
  dropHoverFolderPath,
  gitLookup,
  onColumnsChange,
  onToggleCheck,
  onTogglePin,
  onRowClick,
  onRowDoubleClick,
  onRowPointerDown,
  onRowContextMenu,
  onCommitRename,
  onCancelRename,
  t,
}: FileGridProps) {
  const viewportRef = useRef<HTMLDivElement | null>(null);
  const [viewportWidth, setViewportWidth] = useState(480);

  const isLarge = viewMode === 'largeIcons';
  const tileMinWidth = isLarge ? 168 : 112;
  const rowHeight = isLarge ? 196 : 132;
  const thumbSize: 96 | 160 = isLarge ? 160 : 96;

  useEffect(() => {
    const el = viewportRef.current;
    if (!el) return;
    const updateWidth = () => {
      const next = el.clientWidth;
      if (next > 0) setViewportWidth(next);
    };
    updateWidth();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(updateWidth);
    ro.observe(el);
    return () => ro.disconnect();
  }, []);

  const columns = useMemo(
    () => computeGridColumns(viewportWidth, tileMinWidth, GAP_PX, PADDING_H_PX),
    [tileMinWidth, viewportWidth],
  );

  useEffect(() => {
    onColumnsChange?.(columns);
  }, [columns, onColumnsChange]);

  const rowCount = Math.ceil(rows.length / columns);

  const virtualizer = useVirtualizer({
    count: rowCount,
    getScrollElement: () => viewportRef.current,
    estimateSize: () => rowHeight,
    overscan: 4,
  });

  useEffect(() => {
    if (focusedIndex >= 0 && focusedIndex < rows.length) {
      const targetRow = Math.floor(focusedIndex / columns);
      virtualizer.scrollToIndex(targetRow, { align: 'auto' });
    }
  }, [columns, focusedIndex, rows.length, virtualizer]);

  return (
    <div
      ref={viewportRef}
      className="qt-explorer-viewport qt-grid-viewport"
      role="listbox"
      aria-multiselectable="true"
      onContextMenu={(e) => {
        if (e.target === e.currentTarget || (e.target as HTMLElement).classList.contains('qt-grid-row')) {
          onRowContextMenu(null, e);
        }
      }}
    >
      {rows.length === 0 ? (
        <div className="qt-explorer-empty">{t('explorer.emptyDir')}</div>
      ) : (
        <div
          className="qt-grid-canvas"
          style={{ height: `${virtualizer.getTotalSize()}px`, position: 'relative' }}
        >
          {virtualizer.getVirtualItems().map((vRow) => {
            const startIdx = vRow.index * columns;
            const endIdx = Math.min(rows.length, startIdx + columns);
            const slice = rows.slice(startIdx, endIdx);

            return (
              <div
                key={vRow.key}
                className="qt-grid-row"
                style={{
                  position: 'absolute',
                  top: 0,
                  left: 0,
                  width: '100%',
                  height: `${rowHeight}px`,
                  transform: `translateY(${vRow.start}px)`,
                  gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))`,
                }}
              >
                {slice.map((row, colIdx) => {
                  const itemIndex = startIdx + colIdx;
                  const entry = row.entry;
                  const thumbUrl =
                    isLiveBackend && api.getThumbnailUrl
                      ? api.getThumbnailUrl(entry.path, thumbSize, entry.modifiedMs, entry.sizeBytes)
                      : null;

                  return (
                    <FileThumbnailTile
                      key={entry.path}
                      row={row}
                      index={itemIndex}
                      thumbSize={thumbSize}
                      thumbUrl={thumbUrl}
                      selected={selectedPaths.has(entry.path)}
                      checked={checkedPaths.has(entry.path)}
                      focused={focusedIndex === itemIndex}
                      isCut={cutPathSet.has(entry.path.toLowerCase())}
                      isDropHover={
                        Boolean(dropHoverFolderPath) &&
                        dropHoverFolderPath!.toLowerCase() === entry.path.toLowerCase()
                      }
                      isRenaming={renamingPath === entry.path}
                      gitStatus={resolveEntryGitStatus(gitLookup, entry.path, entry.kind)}
                      theme={theme}
                      enableFileColorCoding={enableFileColorCoding}
                      colorRules={colorRules}
                      onToggleCheck={onToggleCheck}
                      onTogglePin={onTogglePin}
                      onClick={onRowClick}
                      onDoubleClick={onRowDoubleClick}
                      onPointerDown={onRowPointerDown}
                      onContextMenu={(target, evt) => onRowContextMenu(target, evt)}
                      onCommitRename={onCommitRename}
                      onCancelRename={onCancelRename}
                      t={t}
                    />
                  );
                })}
              </div>
            );
          })}
        </div>
      )}
    </div>
  );
}
