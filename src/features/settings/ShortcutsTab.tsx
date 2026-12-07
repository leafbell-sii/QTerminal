import { useMemo, useState } from 'react';
import type { KeybindingOverridesFile } from '@/contracts/generated';
import {
  applyKeybindingOverrides,
  DEFAULT_KEYBINDINGS,
  detectShortcutConflicts,
  recordShortcutFromKeyEvent,
} from '@/domain/shortcuts';
import type { Translator } from '@/shared/i18n';

interface ShortcutsTabProps {
  overridesFile: KeybindingOverridesFile;
  t: Translator;
  onChange: (next: KeybindingOverridesFile) => void;
}

export function ShortcutsTab({ overridesFile, t, onChange }: ShortcutsTabProps) {
  const [recordingId, setRecordingId] = useState<string | null>(null);

  const effective = useMemo(
    () => applyKeybindingOverrides(DEFAULT_KEYBINDINGS, overridesFile.overrides),
    [overridesFile.overrides],
  );

  const conflicts = useMemo(() => detectShortcutConflicts(effective), [effective]);

  const handleRecordKeyDown = (bindingId: string, e: React.KeyboardEvent<HTMLButtonElement>) => {
    e.preventDefault();
    e.stopPropagation();
    if (e.code === 'Escape') {
      setRecordingId(null);
      return;
    }
    const recorded = recordShortcutFromKeyEvent({
      code: e.code,
      ctrlKey: e.ctrlKey,
      altKey: e.altKey,
      shiftKey: e.shiftKey,
      metaKey: e.metaKey,
      isComposing: e.nativeEvent.isComposing,
    });
    if (!recorded) return;
    onChange({
      schemaVersion: 1,
      overrides: {
        ...overridesFile.overrides,
        [bindingId]: recorded,
      },
    });
    setRecordingId(null);
  };

  const resetOne = (bindingId: string) => {
    const next = { ...overridesFile.overrides };
    delete next[bindingId];
    onChange({ schemaVersion: 1, overrides: next });
  };

  const resetAll = () => {
    onChange({ schemaVersion: 1, overrides: {} });
  };

  return (
    <div className="qt-settings-grid">
      <div className="qt-field-row" style={{ justifyContent: 'flex-end' }}>
        <button type="button" className="qt-btn qt-btn--xs" onClick={resetAll}>
          {t('settings.shortcutsResetAll')}
        </button>
      </div>

      {conflicts.length > 0 && (
        <div className="qt-conflict-box" role="alert">
          {conflicts.map((conflict, idx) => (
            <div key={`${conflict.kind}-${conflict.canonicalShortcut}-${idx}`}>
              {conflict.kind === 'shadows_terminal_signal'
                ? t('settings.shortcutsConflictShell', { shortcut: conflict.canonicalShortcut })
                : t('settings.shortcutsConflictDup', {
                    context: conflict.context,
                    shortcut: conflict.canonicalShortcut,
                  })}
            </div>
          ))}
        </div>
      )}

      <div className="qt-shortcuts-list">
        {effective
          .filter((b) => b.context !== 'modal')
          .map((binding) => {
            const isOverridden = Boolean(overridesFile.overrides[binding.id]);
            const isRecording = recordingId === binding.id;
            const hasConflict = conflicts.some((c) => c.bindingIds.includes(binding.id));
            return (
              <div
                key={binding.id}
                className={`qt-shortcut-row ${hasConflict ? 'qt-shortcut-row--conflict' : ''}`}
              >
                <div className="qt-shortcut-row__meta">
                  <span className="qt-shortcut-row__id">{binding.id}</span>
                  <span className="qt-shortcut-row__ctx">{binding.context}</span>
                </div>
                <div className="qt-field-row">
                  <code className="qt-kbd">{binding.shortcut}</code>
                  <button
                    type="button"
                    className={`qt-btn qt-btn--xs ${isRecording ? 'qt-btn--primary' : ''}`}
                    onClick={() => setRecordingId(isRecording ? null : binding.id)}
                    onKeyDown={
                      isRecording ? (e) => handleRecordKeyDown(binding.id, e) : undefined
                    }
                  >
                    {isRecording ? t('settings.shortcutsRecording') : t('settings.shortcutsRecord')}
                  </button>
                  {isOverridden && (
                    <button
                      type="button"
                      className="qt-btn qt-btn--xs"
                      onClick={() => resetOne(binding.id)}
                    >
                      {t('settings.shortcutsReset')}
                    </button>
                  )}
                </div>
              </div>
            );
          })}
      </div>
    </div>
  );
}
