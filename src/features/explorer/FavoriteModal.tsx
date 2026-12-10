import { useEffect, useRef, useState } from 'react';
import type { FavoriteEntry } from '@/contracts/generated';
import { deriveFavoriteLabel } from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';

export interface FavoriteModalState {
  mode: 'add' | 'edit';
  index?: number;
  initialLabel: string;
  initialPath: string;
}

interface FavoriteModalProps {
  state: FavoriteModalState;
  onSave: (entry: FavoriteEntry) => void;
  onDelete?: () => void;
  onCancel: () => void;
  t: Translator;
}

export function FavoriteModal({ state, onSave, onDelete, onCancel, t }: FavoriteModalProps) {
  const [label, setLabel] = useState(state.initialLabel);
  const [path, setPath] = useState(state.initialPath);
  const labelInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    labelInputRef.current?.focus();
    labelInputRef.current?.select();
  }, []);

  const trimmedPath = path.trim();
  const canSave = trimmedPath.length > 0;

  const handleSubmit = () => {
    if (!canSave) return;
    onSave({
      label: label.trim() || deriveFavoriteLabel(trimmedPath),
      path: trimmedPath,
    });
  };

  return (
    <div className="qt-explorer-modal-backdrop" onPointerDown={onCancel}>
      <div
        className="qt-explorer-modal"
        role="dialog"
        aria-modal="true"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      >
        <h3 className="qt-explorer-modal__title">
          {state.mode === 'add' ? t('favorites.addTitle') : t('favorites.editTitle')}
        </h3>

        <label className="qt-favorite-field">
          <span>{t('favorites.label')}</span>
          <input
            ref={labelInputRef}
            className="qt-explorer-path-input"
            value={label}
            placeholder={deriveFavoriteLabel(trimmedPath)}
            onChange={(e) => setLabel(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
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
            placeholder="C:\Users\..."
            onChange={(e) => setPath(e.target.value)}
            onKeyDown={(e) => {
              e.stopPropagation();
              if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                e.preventDefault();
                handleSubmit();
              }
            }}
          />
        </label>

        <div className="qt-explorer-modal__actions qt-favorite-modal__actions">
          {state.mode === 'edit' && onDelete ? (
            <button
              type="button"
              className="qt-explorer-btn qt-explorer-btn--danger"
              onClick={onDelete}
            >
              {t('favorites.delete')}
            </button>
          ) : (
            <span />
          )}
          <div className="qt-explorer-modal__actions">
            <button type="button" className="qt-explorer-btn" onClick={onCancel}>
              {t('explorer.cancel')}
            </button>
            <button
              type="button"
              className="qt-explorer-btn qt-explorer-btn--primary"
              disabled={!canSave}
              onClick={handleSubmit}
            >
              {t('settings.save')}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
