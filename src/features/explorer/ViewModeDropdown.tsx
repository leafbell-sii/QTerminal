import { useEffect, useRef, useState } from 'react';
import type { ExplorerViewMode } from '@/contracts/generated';
import type { Translator } from '@/shared/i18n';

interface ViewModeDropdownProps {
  mode: ExplorerViewMode;
  onChange: (next: ExplorerViewMode) => void;
  t: Translator;
}

const VIEW_MODES: readonly ExplorerViewMode[] = ['details', 'mediumIcons', 'largeIcons'];

function ViewModeGlyph({ mode }: { mode: ExplorerViewMode }) {
  if (mode === 'details') {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="3" width="12" height="2" rx="0.5" fill="currentColor" />
        <rect x="2" y="7" width="12" height="2" rx="0.5" fill="currentColor" />
        <rect x="2" y="11" width="12" height="2" rx="0.5" fill="currentColor" />
      </svg>
    );
  }
  if (mode === 'mediumIcons') {
    return (
      <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
        <rect x="2" y="2" width="5" height="5" rx="1" fill="currentColor" />
        <rect x="9" y="2" width="5" height="5" rx="1" fill="currentColor" />
        <rect x="2" y="9" width="5" height="5" rx="1" fill="currentColor" />
        <rect x="9" y="9" width="5" height="5" rx="1" fill="currentColor" />
      </svg>
    );
  }
  return (
    <svg width="13" height="13" viewBox="0 0 16 16" aria-hidden="true">
      <rect x="1.5" y="2" width="13" height="8" rx="1.2" fill="none" stroke="currentColor" strokeWidth="1.5" />
      <circle cx="5.2" cy="5.2" r="1.1" fill="currentColor" />
      <path d="M3 9 L6.2 6.2 L8.5 8 L10.6 5.8 L13.5 9 Z" fill="currentColor" />
      <rect x="3" y="12" width="10" height="2" rx="0.6" fill="currentColor" />
    </svg>
  );
}

export function ViewModeDropdown({ mode, onChange, t }: ViewModeDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setOpen(false);
      }
    };
    document.addEventListener('mousedown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const labelFor = (m: ExplorerViewMode) => {
    switch (m) {
      case 'details':
        return t('explorer.viewDetails');
      case 'mediumIcons':
        return t('explorer.viewMediumIcons');
      case 'largeIcons':
        return t('explorer.viewLargeIcons');
    }
  };

  return (
    <div ref={rootRef} className="qt-viewmode-dropdown">
      <button
        type="button"
        className={`qt-explorer-nav-btn qt-viewmode-trigger ${open ? 'qt-explorer-nav-btn--active' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((prev) => !prev)}
        title={t('explorer.viewModeButtonHint')}
        aria-label={t('explorer.viewModeButtonHint')}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <ViewModeGlyph mode={mode} />
        <span className="qt-viewmode-caret" aria-hidden="true">
          ▾
        </span>
      </button>

      {open && (
        <div className="qt-viewmode-menu" role="menu" aria-label={t('explorer.viewModeButtonHint')}>
          {VIEW_MODES.map((option) => {
            const active = option === mode;
            return (
              <button
                key={option}
                type="button"
                role="menuitemradio"
                aria-checked={active}
                className={`qt-viewmode-item ${active ? 'qt-viewmode-item--active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  onChange(option);
                  setOpen(false);
                }}
              >
                <span className="qt-viewmode-check" aria-hidden="true">
                  {active ? '✓' : ''}
                </span>
                <ViewModeGlyph mode={option} />
                <span>{labelFor(option)}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
