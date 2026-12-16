import type { RefObject } from 'react';
import type { Translator } from '@/shared/i18n';

interface ExplorerFilterBarProps {
  inputRef: RefObject<HTMLInputElement | null>;
  value: string;
  onChange: (next: string) => void;
  onClose: () => void;
  t: Translator;
}

export function ExplorerFilterBar({
  inputRef,
  value,
  onChange,
  onClose,
  t,
}: ExplorerFilterBarProps) {
  return (
    <div className="qt-explorer-filterbar">
      <input
        ref={inputRef}
        type="text"
        className="qt-explorer-filterbar__input"
        value={value}
        placeholder={t('explorer.filterPlaceholder')}
        onChange={(e) => onChange(e.target.value)}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onClose();
          }
        }}
      />
      <button
        type="button"
        className="qt-explorer-filterbar__close"
        aria-label={t('explorer.filterClose')}
        title={t('explorer.filterClose')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={onClose}
      >
        ✕
      </button>
    </div>
  );
}
