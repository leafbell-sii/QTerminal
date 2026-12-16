import { useEffect, useRef, useState } from 'react';
import type { DriveInfo } from '@/contracts/generated';
import { formatFileSize } from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';

interface DriveDropdownProps {
  drives: readonly DriveInfo[];
  currentPath: string;
  onNavigate: (path: string) => void;
  t: Translator;
}

export function DriveDropdown({ drives, currentPath, onNavigate, t }: DriveDropdownProps) {
  const [open, setOpen] = useState(false);
  const wrapRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (wrapRef.current && !wrapRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown, true);
    window.addEventListener('keydown', onKeyDown, true);
    return () => {
      window.removeEventListener('pointerdown', onPointerDown, true);
      window.removeEventListener('keydown', onKeyDown, true);
    };
  }, [open]);

  if (drives.length === 0) {
    return null;
  }

  const upperPath = currentPath.toUpperCase();
  const activeDrive = drives.find((d) => upperPath.startsWith(d.rootPath.toUpperCase()));
  const activeLabel = (activeDrive?.rootPath ?? drives[0]?.rootPath ?? 'C:\\').replace(/\\$/, '');

  return (
    <div ref={wrapRef} className="qt-drive-dd">
      <button
        type="button"
        className={`qt-drive-dd__trigger ${open ? 'qt-drive-dd__trigger--open' : ''}`}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((prev) => !prev)}
        title={t('explorer.switchDrive')}
        aria-haspopup="menu"
        aria-expanded={open}
      >
        <span>{activeLabel}</span>
        <span className="qt-drive-dd__caret">▾</span>
      </button>

      {open && (
        <div className="qt-drive-dd__menu" role="menu">
          {drives.map((drive) => {
            const short = drive.rootPath.replace(/\\$/, '');
            const isActive = activeDrive?.rootPath === drive.rootPath;
            const freeText =
              drive.totalBytes > 0
                ? `${formatFileSize(drive.freeBytes, 'file')} / ${formatFileSize(drive.totalBytes, 'file')}`
                : '';
            return (
              <button
                key={drive.rootPath}
                type="button"
                role="menuitem"
                className={`qt-drive-dd__item ${isActive ? 'qt-drive-dd__item--active' : ''}`}
                onMouseDown={(e) => e.preventDefault()}
                onClick={() => {
                  setOpen(false);
                  onNavigate(drive.rootPath);
                }}
              >
                <span className="qt-drive-dd__letter">{short}</span>
                <span className="qt-drive-dd__label">{drive.label || drive.rootPath}</span>
                {freeText && <span className="qt-drive-dd__space">{freeText}</span>}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
}
