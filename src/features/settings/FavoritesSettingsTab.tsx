import { useMemo, useState } from 'react';
import type { FavoriteNode } from '@/contracts/generated';
import {
  addFolder,
  collectAllFolderIds,
  collectFolderOptions,
  DEFAULT_FAVORITE_NODES,
  deriveFavoriteLabel,
  moveFavoriteNode,
  removeFavoriteNode,
  updateFavoriteNode,
  upsertBookmark,
} from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';
import { FavoriteTreeView } from '@/shared/ui/FavoriteTreeView';

interface FavoritesSettingsTabProps {
  favorites: readonly FavoriteNode[];
  t: Translator;
  onChange: (next: FavoriteNode[]) => void;
}

interface EditingState {
  node: FavoriteNode;
  label: string;
  path: string;
  parentFolderId: string;
}

export function FavoritesSettingsTab({ favorites, t, onChange }: FavoritesSettingsTabProps) {
  const [expandedIds, setExpandedIds] = useState<Set<string>>(
    () => new Set(collectAllFolderIds(favorites)),
  );
  const [editing, setEditing] = useState<EditingState | null>(null);
  const folderOptions = useMemo(() => collectFolderOptions(favorites), [favorites]);

  const toggleFolder = (folderId: string) => {
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const handleAddFolder = (parentFolderId: string | null) => {
    const { nodes, createdId } = addFolder(favorites, parentFolderId, t('favorites.newFolder'));
    onChange(nodes);
    setExpandedIds((prev) => {
      const next = new Set(prev);
      if (parentFolderId) next.add(parentFolderId);
      next.add(createdId);
      return next;
    });
  };

  const commitEdit = () => {
    if (!editing) return;
    if (editing.node.type === 'folder') {
      onChange(
        updateFavoriteNode(favorites, editing.node.id, {
          name: editing.label.trim() || editing.node.name,
          parentFolderId: editing.parentFolderId || null,
        }),
      );
    } else if (editing.path.trim()) {
      onChange(
        updateFavoriteNode(favorites, editing.node.id, {
          label: editing.label.trim() || deriveFavoriteLabel(editing.path),
          path: editing.path.trim(),
          parentFolderId: editing.parentFolderId || null,
        }),
      );
    }
    setEditing(null);
  };

  return (
    <div className="qt-settings-grid">
      <div className="qt-row-actions">
        <button
          type="button"
          className="qt-btn"
          onClick={() =>
            onChange(upsertBookmark(favorites, null, { label: 'New Favorite', path: 'C:\\' }))
          }
        >
          {t('settings.favoritesAdd')}
        </button>
        <button type="button" className="qt-btn" onClick={() => handleAddFolder(null)}>
          {t('favorites.newFolder')}
        </button>
        <button
          type="button"
          className="qt-btn"
          onClick={() => onChange(DEFAULT_FAVORITE_NODES.map((n) => ({ ...n })))}
        >
          {t('settings.favoritesReset')}
        </button>
      </div>

      {editing && (
        <div className="qt-card qt-settings-grid">
          <div className="qt-field-row">
            <input
              type="text"
              className="qt-input"
              style={{ flex: 1 }}
              value={editing.label}
              placeholder={t('favorites.label')}
              onChange={(e) => setEditing({ ...editing, label: e.target.value })}
            />
            {editing.node.type === 'bookmark' && (
              <input
                type="text"
                className="qt-input"
                style={{ flex: 2 }}
                value={editing.path}
                placeholder={t('favorites.path')}
                onChange={(e) => setEditing({ ...editing, path: e.target.value })}
              />
            )}
            <select
              className="qt-input"
              value={editing.parentFolderId}
              onChange={(e) => setEditing({ ...editing, parentFolderId: e.target.value })}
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
          </div>
          <div className="qt-row-actions" style={{ justifyContent: 'flex-end' }}>
            <button type="button" className="qt-btn qt-btn--xs" onClick={() => setEditing(null)}>
              {t('explorer.cancel')}
            </button>
            <button
              type="button"
              className="qt-btn qt-btn--xs qt-btn--primary"
              onClick={commitEdit}
            >
              {t('settings.save')}
            </button>
          </div>
        </div>
      )}

      <div className="qt-card">
        <FavoriteTreeView
          nodes={favorites}
          allNodes={favorites}
          expandedFolderIds={expandedIds}
          onToggleFolder={toggleFolder}
          onStartEditNode={(node, parentFolderId) =>
            setEditing({
              node,
              label: node.type === 'folder' ? node.name : node.label,
              path: node.type === 'bookmark' ? node.path : '',
              parentFolderId: parentFolderId ?? '',
            })
          }
          onAddSubfolder={(parentFolderId) => handleAddFolder(parentFolderId)}
          onRemoveNode={(nodeId) => onChange(removeFavoriteNode(favorites, nodeId))}
          onMoveNode={(sourceId, targetParentId, targetIndex) =>
            onChange(moveFavoriteNode(favorites, sourceId, targetParentId, targetIndex))
          }
          t={t}
        />
      </div>
    </div>
  );
}
