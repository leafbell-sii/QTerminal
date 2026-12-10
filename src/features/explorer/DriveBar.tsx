import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { DriveInfo, FavoriteEntry } from '@/contracts/generated';
import { favoritePathKey } from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';

interface DriveBarProps {
  drives: readonly DriveInfo[];
  favorites: readonly FavoriteEntry[];
  currentPath: string;
  dropHoverTargetDir?: string | null;
  onNavigate: (path: string) => void;
  onAddFavorite: () => void;
  onEditFavorite: (index: number) => void;
  onDeleteFavorite: (index: number) => void;
  onReorderFavorite: (fromIndex: number, toIndex: number) => void;
  t: Translator;
}

interface FavMenuState {
  index: number;
  x: number;
  y: number;
}

export function DriveBar({
  drives,
  favorites,
  currentPath,
  dropHoverTargetDir,
  onNavigate,
  onAddFavorite,
  onEditFavorite,
  onDeleteFavorite,
  onReorderFavorite,
  t,
}: DriveBarProps) {
  const upperPath = currentPath.toUpperCase();
  const currentKey = favoritePathKey(currentPath);
  const hoverKey = dropHoverTargetDir ? favoritePathKey(dropHoverTargetDir) : null;
  const [favMenu, setFavMenu] = useState<FavMenuState | null>(null);
  const [menuPos, setMenuPos] = useState({ left: 0, top: 0 });
  const menuRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    if (!favMenu) return;
    const el = menuRef.current;
    if (!el) {
      setMenuPos({ left: favMenu.x, top: favMenu.y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const pad = 8;
    setMenuPos({
      left: Math.min(Math.max(pad, favMenu.x), Math.max(pad, window.innerWidth - rect.width - pad)),
      top: Math.min(Math.max(pad, favMenu.y), Math.max(pad, window.innerHeight - rect.height - pad)),
    });
  }, [favMenu]);

  useEffect(() => {
    if (!favMenu) return;
    const close = () => setFavMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setFavMenu(null);
      }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }, [favMenu]);

  return (
    <div className="qt-explorer-drivebar">
      {drives.map((drive) => {
        const isActive = upperPath.startsWith(drive.rootPath.toUpperCase());
        const shortLabel = drive.rootPath.replace(/\\$/, '');
        return (
          <button
            key={drive.rootPath}
            type="button"
            className={`qt-explorer-drivebar__btn ${isActive ? 'qt-explorer-drivebar__btn--active' : ''}`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onNavigate(drive.rootPath)}
            title={drive.label ? `${drive.label} (${drive.rootPath})` : drive.rootPath}
          >
            {shortLabel}
          </button>
        );
      })}

      {drives.length > 0 && <span className="qt-explorer-drivebar__sep" aria-hidden="true" />}

      {favorites.map((fav, index) => {
        const favKey = favoritePathKey(fav.path);
        const isActive = Boolean(currentKey && favKey === currentKey);
        const isDropHover = Boolean(hoverKey && favKey === hoverKey);
        return (
          <button
            key={`${fav.path}-${index}`}
            type="button"
            data-favorite-path={fav.path}
            className={`qt-explorer-drivebar__btn ${isActive ? 'qt-explorer-drivebar__btn--active' : ''} ${
              isDropHover ? 'qt-explorer-drivebar__btn--drop' : ''
            }`}
            onMouseDown={(e) => e.preventDefault()}
            onClick={() => onNavigate(fav.path)}
            onContextMenu={(e) => {
              e.preventDefault();
              e.stopPropagation();
              setFavMenu({ index, x: e.clientX, y: e.clientY });
            }}
            title={`${fav.path} (${t('favorites.chipHint')})`}
          >
            ★ {fav.label}
          </button>
        );
      })}

      <button
        type="button"
        className="qt-explorer-drivebar__btn qt-explorer-drivebar__add"
        onMouseDown={(e) => e.preventDefault()}
        onClick={onAddFavorite}
        title={t('favorites.addCurrentOrCustom')}
        aria-label={t('favorites.addCurrentOrCustom')}
      >
        +
      </button>

      {favMenu && (
        <div
          ref={menuRef}
          className="qt-explorer-menu"
          style={{ left: menuPos.left, top: menuPos.top }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="qt-explorer-menu__item"
            onClick={() => {
              const idx = favMenu.index;
              setFavMenu(null);
              onEditFavorite(idx);
            }}
          >
            {t('favorites.edit')}
          </button>
          <button
            type="button"
            className="qt-explorer-menu__item"
            disabled={favMenu.index <= 0}
            onClick={() => {
              const idx = favMenu.index;
              setFavMenu(null);
              onReorderFavorite(idx, idx - 1);
            }}
          >
            {t('favorites.moveLeft')}
          </button>
          <button
            type="button"
            className="qt-explorer-menu__item"
            disabled={favMenu.index >= favorites.length - 1}
            onClick={() => {
              const idx = favMenu.index;
              setFavMenu(null);
              onReorderFavorite(idx, idx + 1);
            }}
          >
            {t('favorites.moveRight')}
          </button>
          <div className="qt-explorer-menu__sep" />
          <button
            type="button"
            className="qt-explorer-menu__item qt-explorer-menu__item--danger"
            onClick={() => {
              const idx = favMenu.index;
              setFavMenu(null);
              onDeleteFavorite(idx);
            }}
          >
            {t('favorites.delete')}
          </button>
        </div>
      )}
    </div>
  );
}
