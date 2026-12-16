import { useState, type RefObject } from 'react';
import type { Translator } from '@/shared/i18n';

interface ViewerFindBarProps {
  inputRef: RefObject<HTMLInputElement | null>;
  query: string;
  caseSensitive: boolean;
  activeIndex: number;
  totalMatches: number;
  truncated?: boolean;
  onQueryChange: (next: string) => void;
  onToggleCaseSensitive: () => void;
  onNext: () => void;
  onPrev: () => void;
  onClose: () => void;
  t: Translator;
}

export function ViewerFindBar({
  inputRef,
  query,
  caseSensitive,
  activeIndex,
  totalMatches,
  truncated = false,
  onQueryChange,
  onToggleCaseSensitive,
  onNext,
  onPrev,
  onClose,
  t,
}: ViewerFindBarProps) {
  const [composing, setComposing] = useState(false);

  const countLabel =
    query.length === 0
      ? ''
      : totalMatches === 0
        ? '0 / 0'
        : `${activeIndex + 1} / ${totalMatches}${truncated ? '+' : ''}`;

  return (
    <div className="qt-viewer__find-bar" role="search" aria-label={t('viewer.findLabel')}>
      <input
        ref={inputRef}
        type="text"
        className="qt-viewer__find-input"
        value={query}
        placeholder={t('viewer.findPlaceholder')}
        onChange={(e) => onQueryChange(e.target.value)}
        onCompositionStart={() => setComposing(true)}
        onCompositionEnd={() => setComposing(false)}
        onKeyDown={(e) => {
          if (composing || e.nativeEvent.isComposing || e.keyCode === 229) return;
          if (e.key === 'Enter') {
            e.preventDefault();
            e.stopPropagation();
            if (e.shiftKey) {
              onPrev();
            } else {
              onNext();
            }
            return;
          }
          if (e.key === 'Escape') {
            e.preventDefault();
            e.stopPropagation();
            onClose();
          }
        }}
      />
      <span
        className={`qt-viewer__find-count ${query.length > 0 && totalMatches === 0 ? 'qt-viewer__find-count--empty' : ''}`}
      >
        {countLabel}
      </span>
      <button
        type="button"
        className={`qt-viewer__btn qt-viewer__find-toggle ${caseSensitive ? 'qt-viewer__find-toggle--active' : ''}`}
        title={t('viewer.findCaseSensitive')}
        aria-pressed={caseSensitive}
        onClick={onToggleCaseSensitive}
      >
        Aa
      </button>
      <button
        type="button"
        className="qt-viewer__btn"
        title={t('viewer.findPrev')}
        disabled={totalMatches === 0}
        onClick={onPrev}
      >
        ↑
      </button>
      <button
        type="button"
        className="qt-viewer__btn"
        title={t('viewer.findNext')}
        disabled={totalMatches === 0}
        onClick={onNext}
      >
        ↓
      </button>
      <button
        type="button"
        className="qt-viewer__btn"
        title={t('viewer.findClose')}
        onClick={onClose}
      >
        ✕
      </button>
    </div>
  );
}
