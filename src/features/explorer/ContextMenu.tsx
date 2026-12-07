import { useEffect } from 'react';
import type { FileEntry } from '@/contracts/generated';
import type { Translator } from '@/shared/i18n';

export interface ContextMenuState {
  x: number;
  y: number;
  targetEntry: FileEntry | null;
}

interface ContextMenuProps {
  menu: ContextMenuState;
  selectedCount: number;
  onClose: () => void;
  onOpen: () => void;
  onOpenTerminalHere: () => void;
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
  selectedCount,
  onClose,
  onOpen,
  onOpenTerminalHere,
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
  useEffect(() => {
    const close = () => onClose();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey);
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey);
    };
  }, [onClose]);

  const hasSelection = selectedCount > 0;
  const run = (fn: () => void) => {
    onClose();
    fn();
  };

  return (
    <div
      className="qt-explorer-menu"
      style={{ left: menu.x, top: menu.y }}
      onPointerDown={(e) => e.stopPropagation()}
      onContextMenu={(e) => e.preventDefault()}
    >
      {hasSelection && (
        <button type="button" className="qt-explorer-menu__item" onClick={() => run(onOpen)}>
          {t('explorer.menuOpen')}
        </button>
      )}
      <button
        type="button"
        className="qt-explorer-menu__item"
        onClick={() => run(onOpenTerminalHere)}
      >
        {t('explorer.menuOpenTerminal')}
      </button>

      <div className="qt-explorer-menu__sep" />

      <button
        type="button"
        className="qt-explorer-menu__item"
        disabled={!hasSelection}
        onClick={() => run(onCopy)}
      >
        {t('explorer.menuCopy')}
      </button>
      <button
        type="button"
        className="qt-explorer-menu__item"
        disabled={!hasSelection}
        onClick={() => run(onCut)}
      >
        {t('explorer.menuCut')}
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
        disabled={selectedCount !== 1}
        onClick={() => run(onRename)}
      >
        {t('explorer.menuRename')}
      </button>
      <button
        type="button"
        className="qt-explorer-menu__item"
        disabled={!hasSelection}
        onClick={() => run(() => onDelete(false))}
      >
        {t('explorer.menuDelete')}
      </button>
      <button
        type="button"
        className="qt-explorer-menu__item qt-explorer-menu__item--danger"
        disabled={!hasSelection}
        onClick={() => run(() => onDelete(true))}
      >
        {t('explorer.menuDeletePermanent')}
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
