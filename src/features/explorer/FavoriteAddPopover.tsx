import { useEffect, useMemo, useRef, useState } from 'react';
import type { FavoriteNode } from '@/contracts/generated';
import {
  collectFolderOptions,
  deriveFavoriteLabel,
  findBookmarkByPath,
} from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';

interface FavoriteAddPopoverProps {
  currentPath: string;
  favorites: readonly FavoriteNode[];
  onSaveBookmark: (parentFolderId: string | null, entry: { label: string; path: string }) => void;
  onUpdateBookmark: (
    nodeId: string,
    patch: { label: string; path: string; parentFolderId: string | null },
  ) => void;
  onCreateFolder: (parentFolderId: string | null, name: string) => string;
  onRemoveNode: (nodeId: string) => void;
  onClose: () => void;
  t: Translator;
}

export function FavoriteAddPopover({
  currentPath,
  favorites,
  onSaveBookmark,
  onUpdateBookmark,
  onCreateFolder,
  onRemoveNode,
  onClose,
  t,
}: FavoriteAddPopoverProps) {
  const existing = useMemo(
    () => findBookmarkByPath(favorites, currentPath),
    [currentPath, favorites],
  );
  const folderOptions = useMemo(() => collectFolderOptions(favorites), [favorites]);

  const [label, setLabel] = useState(
    () => existing?.node.label ?? deriveFavoriteLabel(currentPath),
  );
  const [path, setPath] = useState(() => existing?.node.path ?? currentPath);
  const [parentFolderId, setParentFolderId] = useState<string>(existing?.parentFolderId ?? '');
  const [creatingFolder, setCreatingFolder] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');

  const popoverRef = useRef<HTMLDivElement | null>(null);
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    labelInputRef.current?.focus();
    labelInputRef.current?.select();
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
        onClose();
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [onClose]);

  const trimmedPath = path.trim();
  const canSave = trimmedPath.length > 0;

  const handleSubmit = () => {
    if (!canSave) return;
    const resolvedParent = parentFolderId || null;
    const resolvedLabel = label.trim() || deriveFavoriteLabel(trimmedPath);
    if (existing) {
      onUpdateBookmark(existing.node.id, {
        label: resolvedLabel,
        path: trimmedPath,
        parentFolderId: resolvedParent,
      });
    } else {
      onSaveBookmark(resolvedParent, { label: resolvedLabel, path: trimmedPath });
    }
    onClose();
  };

  const handleCreateInlineFolder = () => {
    const name = newFolderName.trim();
    if (!name) return;
    const createdId = onCreateFolder(parentFolderId || null, name);
    setParentFolderId(createdId);
    setNewFolderName('');
    setCreatingFolder(false);
  };

  return (
    <div
      ref={popoverRef}
      className="qt-fav-popover qt-fav-popover--add"
      role="dialog"
      aria-label={existing ? t('favorites.editTitle') : t('favorites.addTitle')}
      onKeyDown={(e) => e.stopPropagation()}
    >
      <div className="qt-fav-popover__header">
        <span className="qt-fav-popover__title">
          {existing ? t('favorites.editTitle') : t('favorites.addTitle')}
        </span>
        <button type="button" className="qt-fav-tree__icon-btn" onClick={onClose}>
          ✕
        </button>
      </div>

      <div className="qt-fav-popover__form">
        <label className="qt-favorite-field">
          <span>{t('favorites.label')}</span>
          <input
            ref={labelInputRef}
            className="qt-explorer-path-input"
            value={label}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />
        </label>

        <label className="qt-favorite-field">
          <span>{t('favorites.path')}</span>
          <input
            className="qt-explorer-path-input"
            value={path}
            onChange={(e) => setPath(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />
        </label>

        <label className="qt-favorite-field">
          <span>{t('favorites.folder')}</span>
          <div className="qt-fav-popover__folder-row">
            <select
              className="qt-explorer-path-input"
              value={parentFolderId}
              onChange={(e) => setParentFolderId(e.target.value)}
            >
              <option value="">{t('favorites.rootFolder')}</option>
              {folderOptions.map((opt) => (
                <option key={opt.id} value={opt.id}>
                  {`${'— '.repeat(opt.depth)}${opt.name}`}
                </option>
              ))}
            </select>
            <button
              type="button"
              className="qt-explorer-btn"
              onClick={() => setCreatingFolder((prev) => !prev)}
              title={t('favorites.newFolder')}
            >
              +📁
            </button>
          </div>
        </label>

        {creatingFolder && (
          <div className="qt-fav-popover__inline-create">
            <input
              className="qt-explorer-path-input"
              value={newFolderName}
              placeholder={t('favorites.folderNamePlaceholder')}
              onChange={(e) => setNewFolderName(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                  e.preventDefault();
                  handleCreateInlineFolder();
                } else if (e.key === 'Escape') {
                  e.preventDefault();
                  e.stopPropagation();
                  setCreatingFolder(false);
                }
              }}
            />
            <button
              type="button"
              className="qt-explorer-btn qt-explorer-btn--primary"
              disabled={!newFolderName.trim()}
              onClick={handleCreateInlineFolder}
            >
              {t('favorites.create')}
            </button>
          </div>
        )}
      </div>

      <div className="qt-fav-popover__footer">
        {existing ? (
          <button
            type="button"
            className="qt-explorer-btn qt-explorer-btn--danger"
            onClick={() => {
              onRemoveNode(existing.node.id);
              onClose();
            }}
          >
            {t('favorites.delete')}
          </button>
        ) : (
          <span />
        )}
        <div className="qt-fav-popover__footer-right">
          <button type="button" className="qt-explorer-btn" onClick={onClose}>
            {t('explorer.cancel')}
          </button>
          <button
            type="button"
            className="qt-explorer-btn qt-explorer-btn--primary"
            disabled={!canSave}
            onClick={handleSubmit}
          >
            {t('favorites.done')}
          </button>
        </div>
      </div>
    </div>
  );
}
