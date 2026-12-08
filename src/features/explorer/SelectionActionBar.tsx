import type { Translator } from '@/shared/i18n';

interface SelectionActionBarProps {
  checkedCount: number;
  onCopy: () => void;
  onCut: () => void;
  onDeleteTrash: () => void;
  onDeletePermanent: () => void;
  onClear: () => void;
  t: Translator;
}

export function SelectionActionBar({
  checkedCount,
  onCopy,
  onCut,
  onDeleteTrash,
  onDeletePermanent,
  onClear,
  t,
}: SelectionActionBarProps) {
  if (checkedCount <= 0) {
    return null;
  }

  return (
    <div className="qt-explorer-batchbar" role="toolbar" aria-label={t('explorer.batchToolbar')}>
      <span className="qt-explorer-batchbar__count">
        {t('explorer.checkedCount', { count: checkedCount })}
      </span>
      <div className="qt-explorer-batchbar__actions">
        <button type="button" className="qt-explorer-batchbar__btn" onClick={onCopy}>
          {t('explorer.batchCopy')}
        </button>
        <button type="button" className="qt-explorer-batchbar__btn" onClick={onCut}>
          {t('explorer.batchCut')}
        </button>
        <button
          type="button"
          className="qt-explorer-batchbar__btn qt-explorer-batchbar__btn--danger"
          onClick={onDeleteTrash}
        >
          {t('explorer.batchDelete')}
        </button>
        <button
          type="button"
          className="qt-explorer-batchbar__btn qt-explorer-batchbar__btn--danger"
          onClick={onDeletePermanent}
        >
          {t('explorer.batchDeletePerm')}
        </button>
        <button type="button" className="qt-explorer-batchbar__btn" onClick={onClear}>
          {t('explorer.batchClear')}
        </button>
      </div>
    </div>
  );
}
