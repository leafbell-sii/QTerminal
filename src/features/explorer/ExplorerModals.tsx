import { useEffect, useRef, useState } from 'react';
import type { ConflictPolicy } from '@/contracts/generated';
import { validateWindowsFilename } from '@/domain/explorer';
import type { TranslationKey, Translator } from '@/shared/i18n';

interface ConflictModalProps {
  conflictCount: number;
  onResolve: (policy: ConflictPolicy) => void;
  onCancel: () => void;
  t: Translator;
}

export function ConflictModal({ conflictCount, onResolve, onCancel, t }: ConflictModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div className="qt-explorer-modal-backdrop" onPointerDown={onCancel}>
      <div
        ref={dialogRef}
        className="qt-explorer-modal"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      >
        <h3 className="qt-explorer-modal__title">{t('explorer.conflictTitle')}</h3>
        <p className="qt-explorer-modal__desc">
          {t('explorer.conflictDesc', { count: conflictCount })}
        </p>
        <div className="qt-explorer-modal__actions">
          <button
            type="button"
            className="qt-explorer-btn qt-explorer-btn--primary"
            onClick={() => onResolve('overwrite')}
          >
            {t('explorer.conflictOverwrite')}
          </button>
          <button
            type="button"
            className="qt-explorer-btn"
            onClick={() => onResolve('rename')}
          >
            {t('explorer.conflictRename')}
          </button>
          <button
            type="button"
            className="qt-explorer-btn"
            onClick={() => onResolve('skip')}
          >
            {t('explorer.conflictSkip')}
          </button>
          <button type="button" className="qt-explorer-btn" onClick={onCancel}>
            {t('explorer.conflictCancel')}
          </button>
        </div>
      </div>
    </div>
  );
}

interface ConfirmDeleteModalProps {
  count: number;
  onConfirm: () => void;
  onCancel: () => void;
  t: Translator;
}

export function ConfirmDeleteModal({ count, onConfirm, onCancel, t }: ConfirmDeleteModalProps) {
  const dialogRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    dialogRef.current?.focus();
  }, []);

  return (
    <div className="qt-explorer-modal-backdrop" onPointerDown={onCancel}>
      <div
        ref={dialogRef}
        className="qt-explorer-modal"
        role="dialog"
        aria-modal="true"
        tabIndex={-1}
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      >
        <h3 className="qt-explorer-modal__title">{t('explorer.confirmPermDeleteTitle')}</h3>
        <p className="qt-explorer-modal__desc">
          {t('explorer.confirmPermDeleteDesc', { count })}
        </p>
        <div className="qt-explorer-modal__actions">
          <button type="button" className="qt-explorer-btn" onClick={onCancel}>
            {t('explorer.cancel')}
          </button>
          <button
            type="button"
            className="qt-explorer-btn qt-explorer-btn--danger"
            onClick={onConfirm}
          >
            {t('explorer.confirmDeleteAction')}
          </button>
        </div>
      </div>
    </div>
  );
}

interface CreateItemModalProps {
  kind: 'folder' | 'file';
  targetDir: string;
  onSubmit: (name: string) => void;
  onCancel: () => void;
  t: Translator;
}

export function CreateItemModal({ kind, targetDir, onSubmit, onCancel, t }: CreateItemModalProps) {
  const [name, setName] = useState(kind === 'folder' ? 'New Folder' : 'untitled.txt');
  const inputRef = useRef<HTMLInputElement | null>(null);
  const validationError = validateWindowsFilename(name);

  useEffect(() => {
    if (inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, []);

  const submit = () => {
    if (!validationError) {
      onSubmit(name.trim());
    }
  };

  return (
    <div className="qt-explorer-modal-backdrop" onPointerDown={onCancel}>
      <div
        className="qt-explorer-modal"
        role="dialog"
        aria-modal="true"
        onPointerDown={(e) => e.stopPropagation()}
        onKeyDown={(e) => {
          e.stopPropagation();
          if (e.key === 'Escape') {
            e.preventDefault();
            onCancel();
          }
        }}
      >
        <h3 className="qt-explorer-modal__title">
          {kind === 'folder' ? t('explorer.newFolder') : t('explorer.newFile')}
        </h3>
        <p className="qt-explorer-modal__desc" title={targetDir}>
          {targetDir}
        </p>
        <input
          ref={inputRef}
          className={`qt-explorer-path-input ${validationError ? 'qt-explorer-rename-input--error' : ''}`}
          value={name}
          onChange={(e) => setName(e.target.value)}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
              e.preventDefault();
              submit();
            } else if (e.key === 'Escape') {
              e.preventDefault();
              onCancel();
            }
          }}
        />
        {validationError && (
          <p className="qt-explorer-modal__desc" style={{ color: '#f87171' }}>
            {t(validationError as TranslationKey)}
          </p>
        )}
        <div className="qt-explorer-modal__actions">
          <button type="button" className="qt-explorer-btn" onClick={onCancel}>
            {t('explorer.cancel')}
          </button>
          <button
            type="button"
            className="qt-explorer-btn qt-explorer-btn--primary"
            disabled={Boolean(validationError)}
            onClick={submit}
          >
            OK
          </button>
        </div>
      </div>
    </div>
  );
}
