import type { FavoriteEntry } from '@/contracts/generated';
import {
  DEFAULT_FAVORITE_ENTRIES,
  moveFavorite,
  removeFavorite,
} from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';

interface FavoritesSettingsTabProps {
  favorites: readonly FavoriteEntry[];
  t: Translator;
  onChange: (next: FavoriteEntry[]) => void;
}

export function FavoritesSettingsTab({ favorites, t, onChange }: FavoritesSettingsTabProps) {
  const updateField = (index: number, patch: Partial<FavoriteEntry>) => {
    onChange(
      favorites.map((item, idx) => (idx === index ? { ...item, ...patch } : item)),
    );
  };

  return (
    <div className="qt-settings-grid">
      <div className="qt-row-actions">
        <button
          type="button"
          className="qt-btn"
          onClick={() => onChange([...favorites, { label: 'New Favorite', path: 'C:\\' }])}
        >
          {t('settings.favoritesAdd')}
        </button>
        <button
          type="button"
          className="qt-btn"
          onClick={() => onChange(DEFAULT_FAVORITE_ENTRIES.map((f) => ({ ...f })))}
        >
          {t('settings.favoritesReset')}
        </button>
      </div>

      {favorites.length === 0 ? (
        <div className="qt-settings-empty">{t('favorites.empty')}</div>
      ) : (
        <div className="qt-settings-list">
          {favorites.map((fav, index) => (
            <div key={index} className="qt-card qt-field-row" style={{ alignItems: 'center' }}>
              <input
                type="text"
                className="qt-input"
                style={{ flex: 1 }}
                value={fav.label}
                placeholder={t('favorites.label')}
                onChange={(e) => updateField(index, { label: e.target.value })}
              />
              <input
                type="text"
                className="qt-input"
                style={{ flex: 2 }}
                value={fav.path}
                placeholder={t('favorites.path')}
                onChange={(e) => updateField(index, { path: e.target.value })}
              />
              <button
                type="button"
                className="qt-btn qt-btn--xs"
                disabled={index === 0}
                onClick={() => onChange(moveFavorite(favorites, index, index - 1))}
                title={t('favorites.moveUp')}
              >
                ↑
              </button>
              <button
                type="button"
                className="qt-btn qt-btn--xs"
                disabled={index >= favorites.length - 1}
                onClick={() => onChange(moveFavorite(favorites, index, index + 1))}
                title={t('favorites.moveDown')}
              >
                ↓
              </button>
              <button
                type="button"
                className="qt-btn qt-btn--xs qt-btn--danger"
                onClick={() => onChange(removeFavorite(favorites, index))}
                title={t('favorites.delete')}
              >
                ✕
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
