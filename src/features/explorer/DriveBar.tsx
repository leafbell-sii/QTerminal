import type { DriveInfo } from '@/contracts/generated';
import type { ExplorerFavorite } from '@/stores/explorerStore';

interface DriveBarProps {
  drives: readonly DriveInfo[];
  favorites: readonly ExplorerFavorite[];
  currentPath: string;
  onNavigate: (path: string) => void;
}

export function DriveBar({ drives, favorites, currentPath, onNavigate }: DriveBarProps) {
  const upperPath = currentPath.toUpperCase();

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
            onClick={() => onNavigate(drive.rootPath)}
            title={drive.label ? `${drive.label} (${drive.rootPath})` : drive.rootPath}
          >
            {shortLabel}
          </button>
        );
      })}

      {drives.length > 0 && favorites.length > 0 && (
        <span className="qt-explorer-drivebar__sep" aria-hidden="true" />
      )}

      {favorites.map((fav) => (
        <button
          key={fav.path}
          type="button"
          className="qt-explorer-drivebar__btn"
          onClick={() => onNavigate(fav.path)}
          title={fav.path}
        >
          ★ {fav.label}
        </button>
      ))}
    </div>
  );
}
