import { useEffect, useMemo, useRef, useState } from 'react';
import type { DriveInfo, FavoriteNode } from '@/contracts/generated';
import {
  collectAllFolderIds,
  collectFolderOptions,
  deriveFavoriteLabel,
  filterFavoriteTree,
} from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';
import { FavoriteTreeView } from '@/shared/ui/FavoriteTreeView';

interface EditingNodeState {
  node: FavoriteNode;
  parentFolderId: string | null;
  label: string;
  path: string;
  targetParentId: string;
}

interface NewFolderDraftState {
  parentFolderId: string | null;
  name: string;
}

interface FavoritesPopoverProps {
  drives: readonly DriveInfo[];
  favorites: readonly FavoriteNode[];
  currentPath: string;
  onNavigate: (path: string) => void;
  onOpenInNewTab: (path: string) => void;
  onSaveBookmark: (parentFolderId: string | null, entry: { label: string; path: string }) => void;
  onCreateFolder: (parentFolderId: string | null, name: string) => string;
  onUpdateNode: (
    nodeId: string,
    patch: { name?: string; label?: string; path?: string; parentFolderId?: string | null },
  ) => void;
  onRemoveNode: (nodeId: string) => void;
  onMoveNode: (sourceId: string, targetParentId: string | null, targetIndex?: number) => void;
  onClose: () => void;
  t: Translator;
}

export function FavoritesPopover({
  drives,
  favorites,
  currentPath,
  onNavigate,
  onOpenInNewTab,
  onSaveBookmark,
  onCreateFolder,
  onUpdateNode,
  onRemoveNode,
  onMoveNode,
  onClose,
  t,
}: FavoritesPopoverProps) {
  const [searchQuery, setSearchQuery] = useState('');
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(collectAllFolderIds(favorites)),
  );
  const [editing, setEditing] = useState<EditingNodeState | null>(null);
  const [newFolderDraft, setNewFolderDraft] = useState<NewFolderDraftState | null>(null);

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    searchRef.current?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      if (popoverRef.current && !popoverRef.current.contains(e.target as Node)) {
        onClose();
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        if (editing) {
          setEditing(null);
        } else if (newFolderDraft) {
          setNewFolderDraft(null);
        } else {
          onClose();
        }
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [editing, newFolderDraft, onClose]);

  const filteredNodes = useMemo(
    () => filterFavoriteTree(favorites, searchQuery),
    [favorites, searchQuery],
  );
  const allFolderIds = useMemo(() => collectAllFolderIds(favorites), [favorites]);
  const folderOptions = useMemo(() => collectFolderOptions(favorites), [favorites]);
  const allExpanded = allFolderIds.length > 0 && allFolderIds.every((id) => expandedIds.has(id));
  const upperPath = currentPath.toUpperCase();

  const toggleFolder = (folderId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const toggleExpandAll = () => {
    if (allExpanded) {
      setExpandedIds(new Set());
    } else {
      setExpandedIds(new Set(allFolderIds));
    }
  };

  const commitNewFolder = () => {
    if (!newFolderDraft) return;
    const name = newFolderDraft.name.trim();
    if (!name) return;
    const createdId = onCreateFolder(newFolderDraft.parentFolderId, name);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (newFolderDraft.parentFolderId) next.add(newFolderDraft.parentFolderId);
      next.add(createdId);
      return next;
    });
    setNewFolderDraft(null);
  };

  const commitEdit = () => {
    if (!editing) return;
    if (editing.node.type === 'folder') {
      onUpdateNode(editing.node.id, {
        name: editing.label.trim() || editing.node.name,
        parentFolderId: editing.targetParentId || null,
      });
    } else if (editing.path.trim()) {
      onUpdateNode(editing.node.id, {
        label: editing.label.trim() || deriveFavoriteLabel(editing.path),
        path: editing.path.trim(),
        parentFolderId: editing.targetParentId || null,
      });
    }
    setEditing(null);
  };

  return (
    <div
      ref={popoverRef}
      className="qt-fav-popover qt-fav-popover--hub"
      role="dialog"
      aria-label={t('favorites.hubTitle')}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="qt-fav-popover__header">
        <span className="qt-fav-popover__title">★ {t('favorites.hubTitle')}</span>
        <div className="qt-fav-popover__toolbar">
          <button
            type="button"
            className="qt-fav-popover__tool-btn"
            title={t('favorites.addCurrent')}
            onClick={() =>
              onSaveBookmark(null, {
                label: deriveFavoriteLabel(currentPath),
                path: currentPath,
              })
            }
          >
            +★
          </button>
          <button
            type="button"
            className="qt-fav-popover__tool-btn"
            title={t('favorites.newFolder')}
            onClick={() => setNewFolderDraft({ parentFolderId: null, name: '' })}
          >
            +📁
          </button>
          {allFolderIds.length > 0 && (
            <button
              type="button"
              className="qt-fav-popover__tool-btn"
              title={allExpanded ? t('favorites.collapseAll') : t('favorites.expandAll')}
              onClick={toggleExpandAll}
            >
              {allExpanded ? '⊟' : '⊞'}
            </button>
          )}
          <button type="button" className="qt-fav-popover__tool-btn" onClick={onClose}>
            ✕
          </button>
        </div>
      </div>

      {drives.length > 0 && (
        <div className="qt-fav-popover__drives">
          {drives.map((drive) => {
            const short = drive.rootPath.replace(/\\$/, '');
            const isActive = upperPath.startsWith(drive.rootPath.toUpperCase());
            return (
              <button
                key={drive.rootPath}
                type="button"
                className={`qt-fav-popover__drive-chip ${
                  isActive ? 'qt-fav-popover__drive-chip--active' : ''
                }`}
                title={drive.label ? `${drive.label} (${drive.rootPath})` : drive.rootPath}
                onClick={() => {
                  onNavigate(drive.rootPath);
                  onClose();
                }}
              >
                {short}
              </button>
            );
          })}
        </div>
      )}

      <div className="qt-fav-popover__search">
        <input
          ref={searchRef}
          className="qt-explorer-path-input"
          value={searchQuery}
          placeholder={t('favorites.searchPlaceholder')}
          onChange={(e) => setSearchQuery(e.target.value)}
        />
      </div>

      {newFolderDraft && (
        <div className="qt-fav-popover__inline-create">
          <input
            autoFocus
            className="qt-explorer-path-input"
            value={newFolderDraft.name}
            placeholder={t('favorites.folderNamePlaceholder')}
            onChange={(e) => setNewFolderDraft({ ...newFolderDraft, name: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commitNewFolder();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                setNewFolderDraft(null);
              }
            }}
          />
          <button
            type="button"
            className="qt-explorer-btn qt-explorer-btn--primary"
            disabled={!newFolderDraft.name.trim()}
            onClick={commitNewFolder}
          >
            {t('favorites.create')}
          </button>
        </div>
      )}

      {editing && (
        <div className="qt-fav-popover__edit-panel">
          <input
            autoFocus
            className="qt-explorer-path-input"
            value={editing.label}
            placeholder={t('favorites.label')}
            onChange={(e) => setEditing({ ...editing, label: e.target.value })}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                commitEdit();
              }
            }}
          />
          {editing.node.type === 'bookmark' && (
            <input
              className="qt-explorer-path-input"
              value={editing.path}
              placeholder={t('favorites.path')}
              onChange={(e) => setEditing({ ...editing, path: e.target.value })}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  commitEdit();
                }
              }}
            />
          )}
          <select
            className="qt-explorer-path-input"
            value={editing.targetParentId}
            onChange={(e) => setEditing({ ...editing, targetParentId: e.target.value })}
          >
            <option value="">{t('favorites.rootFolder')}</option>
            {folderOptions
              .filter((opt) => opt.id !== editing.node.id)
              .map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {`${'— '.repeat(opt.depth)}${opt.name}`}
                </option>
              ))}
          </select>
          <div className="qt-fav-popover__footer-right">
            <button type="button" className="qt-explorer-btn" onClick={() => setEditing(null)}>
              {t('explorer.cancel')}
            </button>
            <button
              type="button"
              className="qt-explorer-btn qt-explorer-btn--primary"
              onClick={commitEdit}
            >
              {t('settings.save')}
            </button>
          </div>
        </div>
      )}

      <div className="qt-fav-popover__body">
        <FavoriteTreeView
          nodes={filteredNodes}
          allNodes={favorites}
          expandedFolderIds={expandedIds}
          forceExpandAll={searchQuery.trim().length > 0}
          currentPath={currentPath}
          onToggleFolder={toggleFolder}
          onSelectBookmark={(path, opts) => {
            if (opts?.openInNewTab) {
              onOpenInNewTab(path);
            } else {
              onNavigate(path);
            }
            onClose();
          }}
          onStartEditNode={(node, parentFolderId) =>
            setEditing({
              node,
              parentFolderId,
              label: node.type === 'folder' ? node.name : node.label,
              path: node.type === 'bookmark' ? node.path : '',
              targetParentId: parentFolderId ?? '',
            })
          }
          onAddSubfolder={(parentFolderId) => {
            setExpandedIds((prev) => new Set(prev).add(parentFolderId));
            setNewFolderDraft({ parentFolderId, name: '' });
          }}
          onAddCurrentHere={(parentFolderId) => {
            setExpandedIds((prev) => new Set(prev).add(parentFolderId));
            onSaveBookmark(parentFolderId, {
              label: deriveFavoriteLabel(currentPath),
              path: currentPath,
            });
          }}
          onRemoveNode={onRemoveNode}
          onMoveNode={onMoveNode}
          t={t}
        />
      </div>
    </div>
  );
}
