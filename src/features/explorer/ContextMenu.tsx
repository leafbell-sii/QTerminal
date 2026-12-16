import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import type { FileEntry } from '@/contracts/generated';
import type { Translator } from '@/shared/i18n';

export interface ContextMenuState {
  x: number;
  y: number;
  targetEntry: FileEntry | null;
}

interface ContextMenuProps {
  menu: ContextMenuState;
  actionTargetCount: number;
  canRename: boolean;
  canPinTarget: boolean;
  isPinTargetPinned: boolean;
  isFavoriteTarget: boolean;
  isTargetAlreadyFavorited: boolean;
  onClose: () => void;
  onOpen: () => void;
  onOpenInlineViewer: () => void;
  onOpenTerminalHere: () => void;
  onTogglePinTarget: () => void;
  onToggleFavoriteTarget: () => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onCopyPath: () => void;
  onRename: () => void;
  onDelete: (permanent: boolean) => void;
  onNewFolder: () => void;
  onNewFile: () => void;
  onRevealInOs: () => void;
  t: Translator;
}

export function ContextMenu({
  menu,
  actionTargetCount,
  canRename,
  canPinTarget,
  isPinTargetPinned,
  isFavoriteTarget,
  isTargetAlreadyFavorited,
  onClose,
  onOpen,
  onOpenInlineViewer,
  onOpenTerminalHere,
  onTogglePinTarget,
  onToggleFavoriteTarget,
  onCopy,
  onCut,
  onPaste,
  onCopyPath,
  onRename,
  onDelete,
  onNewFolder,
  onNewFile,
  onRevealInOs,
  t,
}: ContextMenuProps) {
  const menuRef = useRef<HTMLDivElement | null>(null);
  const [pos, setPos] = useState({ left: menu.x, top: menu.y });

  useLayoutEffect(() => {
    const el = menuRef.current;
    if (!el) {
      setPos({ left: menu.x, top: menu.y });
      return;
    }
    const rect = el.getBoundingClientRect();
    const pad = 8;
    const maxLeft = Math.max(pad, window.innerWidth - rect.width - pad);
    const maxTop = Math.max(pad, window.innerHeight - rect.height - pad);
    setPos({
      left: Math.min(Math.max(pad, menu.x), maxLeft),
      top: Math.min(Math.max(pad, menu.y), maxTop),
    });
  }, [menu.x, menu.y]);

  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose();
      }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }, [onClose]);

  const hasTargets = actionTargetCount > 0;
  const isTargetFile = menu.targetEntry !== null && menu.targetEntry.kind !== 'directory';
  const countSuffix = actionTargetCount > 1 ? ` (${actionTargetCount})` : '';

  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      ref={menuRef}
      className="qt-explorer-menu"
      style={{ left: pos.left, top: pos.top }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {menu.targetEntry && (
        <button type="button" className="qt-explorer-menu__item" onClick={() => run(onOpen)}>
          {t('explorer.menuOpen')}
        </button>
      )}
      {isTargetFile && (
        <button
          type="button"
          className="qt-explorer-menu__item"
          onClick={() => run(onOpenInlineViewer)}
        >
          {t('explorer.menuOpenInlineViewer')}
        </button>
      )}
      <button
        type="button"
        className="qt-explorer-menu__item"
        onClick={() => run(onOpenTerminalHere)}
      >
        {t('explorer.menuOpenTerminal')}
      </button>
      {canPinTarget && (
        <button
          type="button"
          className="qt-explorer-menu__item"
          onClick={() => run(onTogglePinTarget)}
        >
          {isPinTargetPinned
            ? `${t('explorer.menuUnpin')}${countSuffix}`
            : `${t('explorer.menuPin')}${countSuffix}`}
        </button>
      )}
      {isFavoriteTarget && (
        <button
          type="button"
          className="qt-explorer-menu__item"
          onClick={() => run(onToggleFavoriteTarget)}
        >
          {isTargetAlreadyFavorited ? t('favorites.menuRemove') : t('favorites.menuAdd')}
        </button>
      )}

      <div className="qt-explorer-menu__sep" />

      <button
        type="button"
        className="qt-explorer-menu__item"
        disabled={!hasTargets}
        onClick={() => run(onCopy)}
      >
        {`${t('explorer.menuCopy')}${countSuffix}`}
      </button>
      <button
        type="button"
        className="qt-explorer-menu__item"
        disabled={!hasTargets}
        onClick={() => run(onCut)}
      >
        {`${t('explorer.menuCut')}${countSuffix}`}
      </button>
      <button type="button" className="qt-explorer-menu__item" onClick={() => run(onPaste)}>
        {t('explorer.menuPaste')}
      </button>
      <button
        type="button"
        className="qt-explorer-menu__item"
        onClick={() => run(onCopyPath)}
      >
        {t('explorer.menuCopyPath')}
      </button>

      <div className="qt-explorer-menu__sep" />

      <button
        type="button"
        className="qt-explorer-menu__item"
        disabled={!canRename}
        onClick={() => run(onRename)}
      >
        {t('explorer.menuRename')}
      </button>
      <button
        type="button"
        className="qt-explorer-menu__item"
        disabled={!hasTargets}
        onClick={() => run(() => onDelete(false))}
      >
        {`${t('explorer.menuDelete')}${countSuffix}`}
      </button>
      <button
        type="button"
        className="qt-explorer-menu__item qt-explorer-menu__item--danger"
        disabled={!hasTargets}
        onClick={() => run(() => onDelete(true))}
      >
        {`${t('explorer.menuDeletePermanent')}${countSuffix}`}
      </button>

      <div className="qt-explorer-menu__sep" />

      <button type="button" className="qt-explorer-menu__item" onClick={() => run(onNewFolder)}>
        {t('explorer.menuNewFolder')}
      </button>
      <button type="button" className="qt-explorer-menu__item" onClick={() => run(onNewFile)}>
        {t('explorer.menuNewFile')}
      </button>

      <div className="qt-explorer-menu__sep" />

      <button type="button" className="qt-explorer-menu__item" onClick={() => run(onRevealInOs)}>
        {t('explorer.menuRevealInOs')}
      </button>
    </div>
  );
}
