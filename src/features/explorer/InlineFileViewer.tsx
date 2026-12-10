import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import type { FileContentDto, FileEntry } from '@/contracts/generated';
import {
  applyAutoIndentNewline,
  applyShiftTabOutdent,
  applyTabIndent,
  canEditInInlineViewer,
  formatFileSize,
  INLINE_PREVIEW_MAX_BYTES,
  isMarkdownExtension,
  restoreLineEndings,
  type TextEditResult,
} from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';
import { FileIcon } from './FileIcon';
import { MarkdownPreview } from './MarkdownPreview';
import './viewer.css';

interface InlineFileViewerProps {
  entry: FileEntry;
  api: BackendApi;
  isLiveBackend: boolean;
  onClose: () => void;
  onSaved: () => void;
  onOpenExternal: (path: string) => void;
  t: Translator;
}

export function InlineFileViewer({
  entry,
  api,
  isLiveBackend,
  onClose,
  onSaved,
  onOpenExternal,
  t,
}: InlineFileViewerProps) {
  const isMarkdown = isMarkdownExtension(entry.extension);
  const [loading, setLoading] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [data, setData] = useState<FileContentDto | null>(null);
  const [draft, setDraft] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [mdMode, setMdMode] = useState<'preview' | 'edit'>(() => (isMarkdown ? 'preview' : 'edit'));
  const [saving, setSaving] = useState(false);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [confirmDiscard, setConfirmDiscard] = useState(false);

  const viewerRef = useRef<HTMLDivElement | null>(null);
  const gutterRef = useRef<HTMLDivElement | null>(null);
  const textareaRef = useRef<HTMLTextAreaElement | null>(null);

  useEffect(() => {
    viewerRef.current?.focus();
  }, [entry.path]);

  useEffect(() => {
    if (!loading && mdMode === 'edit' && data?.kind === 'text') {
      textareaRef.current?.focus();
    }
  }, [data?.kind, loading, mdMode]);

  useEffect(() => {
    let active = true;
    setLoading(true);
    setErrorMsg(null);
    setStatusMsg(null);
    setConfirmDiscard(false);
    setMdMode(isMarkdownExtension(entry.extension) ? 'preview' : 'edit');

    if (!isLiveBackend) {
      setLoading(false);
      setData(null);
      setErrorMsg(t('explorer.previewNotice'));
      return;
    }

    void api
      .explorerReadFilePreview(entry.path, INLINE_PREVIEW_MAX_BYTES)
      .then((res) => {
        if (!active) return;
        setData(res);
        const text = res.content ?? '';
        setDraft(text);
        setSavedContent(text);
        setLoading(false);
      })
      .catch((err) => {
        if (!active) return;
        setErrorMsg(err instanceof Error ? err.message : String(err));
        setLoading(false);
      });

    return () => {
      active = false;
    };
  }, [api, entry.extension, entry.path, isLiveBackend, t]);

  const editable = Boolean(
    data && data.kind === 'text' && canEditInInlineViewer(data.sizeBytes, data.isReadOnly),
  );
  const isDirty = data?.kind === 'text' && draft !== savedContent;

  const lineCount = useMemo(() => {
    if (!draft) return 1;
    let count = 1;
    for (let i = 0; i < draft.length; i += 1) {
      if (draft.charCodeAt(i) === 10) count += 1;
    }
    return count;
  }, [draft]);

  const lineNumbers = useMemo(
    () => Array.from({ length: lineCount }, (_, i) => i + 1).join('\n'),
    [lineCount],
  );

  const handleSave = useCallback(async (): Promise<boolean> => {
    if (!data || !editable || saving) return false;
    setSaving(true);
    setErrorMsg(null);
    try {
      const payload = restoreLineEndings(draft, data.lineEnding);
      const res = await api.explorerWriteTextFile(entry.path, payload);
      setSavedContent(draft);
      setData((prev) => (prev ? { ...prev, sizeBytes: res.bytesWritten } : prev));
      setStatusMsg(t('viewer.saved'));
      onSaved();
      return true;
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : String(err));
      return false;
    } finally {
      setSaving(false);
    }
  }, [api, data, draft, editable, entry.path, onSaved, saving, t]);

  const requestClose = useCallback(() => {
    if (isDirty) {
      setConfirmDiscard(true);
    } else {
      onClose();
    }
  }, [isDirty, onClose]);

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    if (e.nativeEvent.isComposing) return;
    if ((e.ctrlKey || e.metaKey) && !e.altKey && !e.shiftKey && e.code === 'KeyS') {
      e.preventDefault();
      e.stopPropagation();
      if (editable && isDirty) {
        void handleSave();
      }
      return;
    }
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      if (confirmDiscard) {
        setConfirmDiscard(false);
      } else {
        requestClose();
      }
    }
  };

  const applyTextareaEdit = (el: HTMLTextAreaElement, edit: TextEditResult) => {
    // Preserve native Undo/Redo stack in Chromium/WebView2 when supported.
    let appliedViaCommand = false;
    if (typeof document.execCommand === 'function') {
      try {
        el.setSelectionRange(edit.replaceStart, edit.replaceEnd);
        appliedViaCommand =
          document.execCommand('insertText', false, edit.replacement) &&
          el.value === edit.text;
      } catch {
        appliedViaCommand = false;
      }
    }

    if (!appliedViaCommand) {
      setDraft(edit.text);
    }
    setStatusMsg(null);
    requestAnimationFrame(() => {
      if (textareaRef.current) {
        textareaRef.current.selectionStart = edit.selectionStart;
        textareaRef.current.selectionEnd = edit.selectionEnd;
      }
    });
  };

  const handleTextareaKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.nativeEvent.isComposing || e.keyCode === 229 || !editable) return;
    if (e.ctrlKey || e.altKey || e.metaKey) return;

    if (e.key === 'Tab') {
      e.preventDefault();
      e.stopPropagation();
      const el = e.currentTarget;
      const edit = e.shiftKey
        ? applyShiftTabOutdent(draft, el.selectionStart, el.selectionEnd)
        : applyTabIndent(draft, el.selectionStart, el.selectionEnd);
      if (edit) {
        applyTextareaEdit(el, edit);
      }
      return;
    }

    if (e.key === 'Enter' && !e.shiftKey) {
      const el = e.currentTarget;
      const edit = applyAutoIndentNewline(draft, el.selectionStart, el.selectionEnd);
      if (edit) {
        e.preventDefault();
        e.stopPropagation();
        applyTextareaEdit(el, edit);
      }
    }
  };

  return (
    <div ref={viewerRef} className="qt-viewer" tabIndex={-1} onKeyDown={handleKeyDown}>
      <div className="qt-viewer__header">
        <div className="qt-viewer__title-group">
          <button
            type="button"
            className="qt-viewer__btn"
            onClick={requestClose}
            title={t('viewer.backToList')}
          >
            ← {t('viewer.back')}
          </button>
          <FileIcon entry={entry} />
          <span className="qt-viewer__filename" title={entry.path}>
            {entry.name}
          </span>
          {isDirty && <span className="qt-viewer__dirty-badge">● {t('viewer.modified')}</span>}
          {data?.kind === 'text' && !editable && (
            <span className="qt-viewer__ro-badge">{t('viewer.readOnly')}</span>
          )}
        </div>

        <div className="qt-viewer__actions">
          {isMarkdown && data?.kind === 'text' && (
            <div className="qt-viewer__seg">
              <button
                type="button"
                className={`qt-viewer__seg-btn ${mdMode === 'preview' ? 'qt-viewer__seg-btn--active' : ''}`}
                onClick={() => setMdMode('preview')}
              >
                {t('viewer.modePreview')}
              </button>
              <button
                type="button"
                className={`qt-viewer__seg-btn ${mdMode === 'edit' ? 'qt-viewer__seg-btn--active' : ''}`}
                onClick={() => setMdMode('edit')}
              >
                {t('viewer.modeEdit')}
              </button>
            </div>
          )}

          {editable && (
            <>
              <button
                type="button"
                className="qt-viewer__btn qt-viewer__btn--primary"
                disabled={!isDirty || saving}
                onClick={() => void handleSave()}
              >
                {saving ? t('viewer.saving') : t('viewer.save')}
              </button>
              {isDirty && (
                <button
                  type="button"
                  className="qt-viewer__btn"
                  onClick={() => {
                    setDraft(savedContent);
                    setStatusMsg(null);
                  }}
                >
                  {t('viewer.revert')}
                </button>
              )}
            </>
          )}

          <button
            type="button"
            className="qt-viewer__btn"
            onClick={() => onOpenExternal(entry.path)}
          >
            {t('viewer.openExternal')}
          </button>
        </div>
      </div>

      {confirmDiscard && (
        <div className="qt-viewer__discard-bar" role="alert">
          <span>{t('viewer.unsavedPrompt')}</span>
          <div className="qt-viewer__actions">
            <button
              type="button"
              className="qt-viewer__btn qt-viewer__btn--primary"
              onClick={() => {
                void handleSave().then((ok) => {
                  if (ok) onClose();
                });
              }}
            >
              {t('viewer.saveAndClose')}
            </button>
            <button
              type="button"
              className="qt-viewer__btn qt-viewer__btn--danger"
              onClick={onClose}
            >
              {t('viewer.discardAndClose')}
            </button>
            <button
              type="button"
              className="qt-viewer__btn"
              onClick={() => setConfirmDiscard(false)}
            >
              {t('explorer.cancel')}
            </button>
          </div>
        </div>
      )}

      {errorMsg && <div className="qt-explorer-error-banner">{errorMsg}</div>}

      <div className="qt-viewer__body">
        {loading ? (
          <div className="qt-viewer__notice">{t('explorer.loading')}</div>
        ) : !data ? (
          <div className="qt-viewer__notice">{errorMsg ?? t('viewer.cannotPreview')}</div>
        ) : data.kind === 'binary' ? (
          <div className="qt-viewer__notice">
            <p>{t('viewer.binaryNotice')}</p>
            <button
              type="button"
              className="qt-viewer__btn qt-viewer__btn--primary"
              onClick={() => onOpenExternal(entry.path)}
            >
              {t('viewer.openExternal')}
            </button>
          </div>
        ) : data.kind === 'tooLarge' ? (
          <div className="qt-viewer__notice">
            <p>{t('viewer.tooLargeNotice', { size: formatFileSize(data.sizeBytes, 'file') })}</p>
            <button
              type="button"
              className="qt-viewer__btn qt-viewer__btn--primary"
              onClick={() => onOpenExternal(entry.path)}
            >
              {t('viewer.openExternal')}
            </button>
          </div>
        ) : data.kind === 'image' && data.content ? (
          <div className="qt-viewer__image-wrap">
            <img className="qt-viewer__image" src={data.content} alt={entry.name} />
          </div>
        ) : isMarkdown && mdMode === 'preview' ? (
          <div className="qt-viewer__markdown-scroll">
            <MarkdownPreview source={draft} onOpenExternal={onOpenExternal} />
          </div>
        ) : (
          <div className="qt-viewer__editor-wrap">
            <div ref={gutterRef} className="qt-viewer__gutter" aria-hidden="true">
              {lineNumbers}
            </div>
            <textarea
              ref={textareaRef}
              className="qt-viewer__textarea"
              value={draft}
              readOnly={!editable}
              spellCheck={false}
              onChange={(e) => {
                setDraft(e.target.value);
                setStatusMsg(null);
              }}
              onKeyDown={handleTextareaKeyDown}
              onScroll={(e) => {
                if (gutterRef.current) {
                  gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                }
              }}
            />
          </div>
        )}
      </div>

      <div className="qt-viewer__footer">
        <span>
          {data?.kind === 'text'
            ? t('viewer.textMeta', {
                lines: lineCount,
                chars: draft.length,
                eol: data.encoding ? `${data.encoding} · ${data.lineEnding}` : data.lineEnding,
              })
            : formatFileSize(data?.sizeBytes ?? entry.sizeBytes, 'file')}
        </span>
        <span>{statusMsg ?? formatFileSize(data?.sizeBytes ?? entry.sizeBytes, 'file')}</span>
      </div>
    </div>
  );
}
