import { useEffect, useRef, useState } from 'react';
import type { FileColorRule, FileEntry } from '@/contracts/generated';
import {
  adjustColorForTheme,
  getRenameSelectionRange,
  matchFileColor,
  validateWindowsFilename,
  type ResolvedGitStatus,
  type TreeRow,
} from '@/domain/explorer';
import type { TranslationKey, Translator } from '@/shared/i18n';
import type { ThemeMode } from '@/stores/settingsStore';
import { FileIcon } from './FileIcon';

interface FileThumbnailTileProps {
  row: TreeRow;
  index: number;
  thumbSize: 96 | 160;
  thumbUrl: string | null;
  selected: boolean;
  checked: boolean;
  focused: boolean;
  isCut: boolean;
  isDropHover: boolean;
  isRenaming: boolean;
  gitStatus?: ResolvedGitStatus | null;
  theme: ThemeMode;
  enableFileColorCoding: boolean;
  colorRules: readonly FileColorRule[];
  onToggleCheck: (path: string) => void;
  onTogglePin: (parentPath: string, itemName: string) => void;
  onClick: (index: number, entry: FileEntry, event: React.MouseEvent) => void;
  onDoubleClick: (entry: FileEntry) => void;
  onPointerDown?: (entry: FileEntry, event: React.PointerEvent<HTMLDivElement>) => void;
  onContextMenu: (entry: FileEntry, event: React.MouseEvent) => void;
  onCommitRename: (entry: FileEntry, newName: string) => void;
  onCancelRename: () => void;
  t: Translator;
}

export function FileThumbnailTile({
  row,
  index,
  thumbSize,
  thumbUrl,
  selected,
  checked,
  focused,
  isCut,
  isDropHover,
  isRenaming,
  gitStatus,
  theme,
  enableFileColorCoding,
  colorRules,
  onToggleCheck,
  onTogglePin,
  onClick,
  onDoubleClick,
  onPointerDown,
  onContextMenu,
  onCommitRename,
  onCancelRename,
  t,
}: FileThumbnailTileProps) {
  const { entry } = row;
  const [thumbLoaded, setThumbLoaded] = useState(false);
  const [thumbFailed, setThumbFailed] = useState(false);
  const [renameDraft, setRenameDraft] = useState(entry.name);
  const [renameErr, setRenameErr] = useState<string | null>(null);
  const renameInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setThumbLoaded(false);
    setThumbFailed(false);
  }, [thumbUrl]);

  useEffect(() => {
    if (!isRenaming) return;
    setRenameDraft(entry.name);
    setRenameErr(null);
    requestAnimationFrame(() => {
      const input = renameInputRef.current;
      if (!input) return;
      input.focus();
      const range = getRenameSelectionRange(entry.name, entry.kind);
      input.setSelectionRange(range.start, range.end);
    });
  }, [entry.kind, entry.name, isRenaming]);

  const colorMatch = enableFileColorCoding ? matchFileColor(entry, colorRules) : null;
  const nameStyle: React.CSSProperties | undefined = colorMatch
    ? {
        color: adjustColorForTheme(colorMatch.color, theme),
        fontWeight: colorMatch.bold ? 600 : undefined,
      }
    : undefined;

  const commitRename = () => {
    const trimmed = renameDraft.trim();
    if (!trimmed || trimmed === entry.name) {
      onCancelRename();
      return;
    }
    const errKey = validateWindowsFilename(trimmed);
    if (errKey) {
      setRenameErr(t(errKey as Parameters<Translator>[0]));
      return;
    }
    onCommitRename(entry, trimmed);
  };

  const tileClasses = [
    'qt-grid-tile',
    thumbSize === 160 ? 'qt-grid-tile--large' : 'qt-grid-tile--medium',
    selected ? 'qt-grid-tile--selected' : '',
    focused ? 'qt-grid-tile--focused' : '',
    isCut ? 'qt-grid-tile--cut' : '',
    gitStatus?.isIgnored ? 'qt-grid-tile--git-ignored' : '',
    isDropHover ? 'qt-grid-tile--drop-target' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const gitTooltip = gitStatus
    ? gitStatus.isFolderAggregate
      ? t('git.folderChanged', {
          status: t(`git.status.${gitStatus.status}` as TranslationKey),
        })
      : t(`git.status.${gitStatus.status}` as TranslationKey)
    : undefined;

  return (
    <div
      className={tileClasses}
      role="option"
      aria-selected={selected}
      data-entry-path={entry.path}
      data-folder-path={entry.kind === 'directory' ? entry.path : undefined}
      onClick={(e) => onClick(index, entry, e)}
      onDoubleClick={() => onDoubleClick(entry)}
      onPointerDown={(e) => onPointerDown?.(entry, e)}
      onContextMenu={(e) => onContextMenu(entry, e)}
    >
      <input
        type="checkbox"
        className={`qt-grid-tile__check ${checked ? 'qt-grid-tile__check--visible' : ''}`}
        checked={checked}
        tabIndex={-1}
        aria-label={entry.name}
        onClick={(e) => e.stopPropagation()}
        onChange={() => onToggleCheck(entry.path)}
      />

      <button
        type="button"
        className={`qt-grid-tile__pin ${row.isPinned ? 'qt-grid-tile__pin--active' : ''}`}
        tabIndex={-1}
        title={row.isPinned ? t('explorer.unpinItemHint') : t('explorer.pinItemHint')}
        aria-label={row.isPinned ? t('explorer.unpinItemHint') : t('explorer.pinItemHint')}
        aria-pressed={row.isPinned}
        onMouseDown={(e) => e.preventDefault()}
        onClick={(e) => {
          e.stopPropagation();
          onTogglePin(row.parentPath, entry.name);
        }}
      >
        📌
      </button>

      {gitStatus && !gitStatus.isIgnored && gitStatus.badgeCode && (
        <span
          className={`qt-grid-tile__git-badge qt-git-badge qt-git-badge--${gitStatus.status} ${
            gitStatus.isFolderAggregate ? 'qt-git-badge--folder' : ''
          }`}
          title={gitTooltip}
          aria-label={gitTooltip}
        >
          {gitStatus.isFolderAggregate ? '●' : gitStatus.badgeCode}
        </span>
      )}

      <div className="qt-grid-tile__preview">
        {thumbUrl && !thumbFailed && (
          <img
            src={thumbUrl}
            alt=""
            className={`qt-grid-tile__img ${thumbLoaded ? 'qt-grid-tile__img--loaded' : ''}`}
            loading="lazy"
            decoding="async"
            draggable={false}
            onLoad={() => setThumbLoaded(true)}
            onError={() => setThumbFailed(true)}
          />
        )}
        {(!thumbUrl || !thumbLoaded || thumbFailed) && (
          <div className="qt-grid-tile__fallback-icon" aria-hidden="true">
            <FileIcon entry={entry} />
          </div>
        )}
      </div>

      {isRenaming ? (
        <div className="qt-grid-tile__rename" onClick={(e) => e.stopPropagation()}>
          <input
            ref={renameInputRef}
            className="qt-explorer-rename-input"
            value={renameDraft}
            onChange={(e) => {
              setRenameDraft(e.target.value);
              setRenameErr(null);
            }}
            onBlur={commitRename}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                e.stopPropagation();
                commitRename();
              } else if (e.key === 'Escape') {
                e.preventDefault();
                e.stopPropagation();
                onCancelRename();
              }
            }}
          />
          {renameErr && <span className="qt-grid-tile__rename-err">{renameErr}</span>}
        </div>
      ) : (
        <span className="qt-grid-tile__name" style={nameStyle} title={entry.name}>
          {entry.name}
        </span>
      )}
    </div>
  );
}
