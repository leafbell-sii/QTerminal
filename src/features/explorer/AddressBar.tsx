import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { DriveInfo, ExplorerViewMode } from '@/contracts/generated';
import { parseBreadcrumbs } from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';
import { DriveDropdown } from './DriveDropdown';
import { ViewModeDropdown } from './ViewModeDropdown';

interface AddressBarProps {
  drives: readonly DriveInfo[];
  path: string;
  canBack: boolean;
  canForward: boolean;
  canUp: boolean;
  showHidden: boolean;
  prioritizePinned: boolean;
  viewMode: ExplorerViewMode;
  isFavorited: boolean;
  isFavoritesHubOpen: boolean;
  dropHoverTargetDir?: string | null;
  gitBranch?: string | null;
  editing: boolean;
  onStartEdit: () => void;
  onCancelEdit: () => void;
  onNavigate: (path: string) => void;
  onBack: () => void;
  onForward: () => void;
  onUp: () => void;
  onRefresh: () => void;
  onToggleHidden: () => void;
  onTogglePrioritizePinned: () => void;
  onViewModeChange: (mode: ExplorerViewMode) => void;
  onToggleFavorite: () => void;
  onToggleFavoritesHub: () => void;
  popoverSlot?: ReactNode;
  t: Translator;
}

export function AddressBar({
  drives,
  path,
  canBack,
  canForward,
  canUp,
  showHidden,
  prioritizePinned,
  viewMode,
  isFavorited,
  isFavoritesHubOpen,
  dropHoverTargetDir,
  gitBranch,
  editing,
  onStartEdit,
  onCancelEdit,
  onNavigate,
  onBack,
  onForward,
  onUp,
  onRefresh,
  onToggleHidden,
  onTogglePrioritizePinned,
  onViewModeChange,
  onToggleFavorite,
  onToggleFavoritesHub,
  popoverSlot,
  t,
}: AddressBarProps) {
  const [draft, setDraft] = useState(path);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setDraft(path);
  }, [path]);

  useEffect(() => {
    if (editing && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editing]);

  const crumbs = parseBreadcrumbs(path);

  const commitPath = () => {
    const trimmed = draft.trim();
    onCancelEdit();
    if (trimmed && trimmed !== path) {
      onNavigate(trimmed);
    }
  };

  return (
    <div className="qt-explorer-address-wrap">
      <div className="qt-explorer-address">
        <button
          type="button"
          className="qt-explorer-nav-btn"
          disabled={!canBack}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onBack}
          title={t('explorer.back')}
        >
          ←
        </button>
        <button
          type="button"
          className="qt-explorer-nav-btn"
          disabled={!canForward}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onForward}
          title={t('explorer.forward')}
        >
          →
        </button>
        <button
          type="button"
          className="qt-explorer-nav-btn"
          disabled={!canUp}
          onMouseDown={(e) => e.preventDefault()}
          onClick={onUp}
          title={t('explorer.up')}
        >
          ↑
        </button>
        <button
          type="button"
          className="qt-explorer-nav-btn"
          onMouseDown={(e) => e.preventDefault()}
          onClick={onRefresh}
          title={t('explorer.refresh')}
        >
          ↻
        </button>

        <DriveDropdown drives={drives} currentPath={path} onNavigate={onNavigate} t={t} />

      {editing ? (
        <input
          ref={inputRef}
          className="qt-explorer-path-input"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          onBlur={commitPath}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              commitPath();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              setDraft(path);
              onCancelEdit();
            }
          }}
        />
      ) : (
        <div
          className="qt-explorer-breadcrumbs"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              onStartEdit();
            }
          }}
        >
          {crumbs.map((seg, idx) => {
            const isDropHover =
              Boolean(dropHoverTargetDir) &&
              dropHoverTargetDir!.toLowerCase() === seg.path.toLowerCase();
            return (
              <span key={seg.path} style={{ display: 'inline-flex', alignItems: 'center' }}>
                {idx > 0 && <span className="qt-explorer-crumb-sep">›</span>}
                <button
                  type="button"
                  data-crumb-path={seg.path}
                  className={`qt-explorer-crumb ${isDropHover ? 'qt-explorer-crumb--drop' : ''}`}
                  onMouseDown={(e) => e.preventDefault()}
                  onClick={() => onNavigate(seg.path)}
                >
                  {seg.label}
                </button>
              </span>
            );
          })}
        </div>
      )}

      {gitBranch && (
        <span
          className="qt-explorer-git-branch"
          title={t('git.branchHint', { branch: gitBranch })}
        >
          <span className="qt-explorer-git-branch__icon" aria-hidden="true">
            ⎇
          </span>
          <span className="qt-explorer-git-branch__name">{gitBranch}</span>
        </span>
      )}

      <button
        type="button"
        className={`qt-explorer-nav-btn ${isFavorited ? 'qt-explorer-nav-btn--fav' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggleFavorite}
        title={isFavorited ? t('favorites.editCurrent') : t('favorites.addCurrent')}
        aria-label={isFavorited ? t('favorites.editCurrent') : t('favorites.addCurrent')}
      >
        {isFavorited ? '★' : '☆'}
      </button>

      <button
        type="button"
        className={`qt-explorer-nav-btn qt-explorer-nav-btn--hub ${
          isFavoritesHubOpen ? 'qt-explorer-nav-btn--active' : ''
        }`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggleFavoritesHub}
        title={t('favorites.hubButtonHint')}
        aria-label={t('favorites.hubButtonHint')}
        aria-expanded={isFavoritesHubOpen}
      >
        ★☰
      </button>

      <button
        type="button"
        className={`qt-explorer-nav-btn ${prioritizePinned ? 'qt-explorer-nav-btn--active' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onTogglePrioritizePinned}
        title={
          prioritizePinned ? t('explorer.pinPriorityOnHint') : t('explorer.pinPriorityOffHint')
        }
        aria-label={
          prioritizePinned ? t('explorer.pinPriorityOnHint') : t('explorer.pinPriorityOffHint')
        }
        aria-pressed={prioritizePinned}
      >
        📌
      </button>

      <ViewModeDropdown mode={viewMode} onChange={onViewModeChange} t={t} />

      <button
        type="button"
        className={`qt-explorer-nav-btn ${showHidden ? 'qt-explorer-nav-btn--active' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onToggleHidden}
        title={t('explorer.toggleHidden')}
      >
        ·H
      </button>
      </div>
      {popoverSlot}
    </div>
  );
}
