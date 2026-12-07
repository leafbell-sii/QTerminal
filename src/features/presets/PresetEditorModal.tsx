import { useEffect, useState } from 'react';
import type {
  DuplicatePolicy,
  ExternalAppConfig,
  OnPresetSwitchPolicy,
  Preset,
} from '@/contracts/generated';
import type { Translator } from '@/shared/i18n';
import { usePresetStore } from '@/stores/presetStore';
import { useUiStore } from '@/stores/uiStore';
import './presets.css';

interface PresetEditorModalProps {
  t: Translator;
  onSave: (preset: Preset) => void;
  onStopProcess: (pid: number, force: boolean) => void;
}

export function PresetEditorModal({ t, onSave, onStopProcess }: PresetEditorModalProps) {
  const activeModal = useUiStore((s) => s.activeModal);
  const closeModal = useUiStore((s) => s.closeModal);
  const editingPreset = usePresetStore((s) => s.editingPreset);
  const setEditingPreset = usePresetStore((s) => s.setEditingPreset);
  const trackedProcesses = usePresetStore((s) => s.trackedProcesses);

  const [draft, setDraft] = useState<Preset | null>(null);

  useEffect(() => {
    if (activeModal === 'preset_editor' && editingPreset) {
      setDraft(structuredClone(editingPreset));
    }
  }, [activeModal, editingPreset]);

  if (activeModal !== 'preset_editor' || !draft) {
    return null;
  }

  const handleClose = () => {
    setEditingPreset(null);
    closeModal();
  };

  const updateTabStartup = (
    paneId: string,
    tabId: string,
    patch: { startupCommand?: string | null; startupCommandWaitForPrompt?: boolean },
  ) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const pane = prev.panes[paneId];
      if (!pane) return prev;
      return {
        ...prev,
        panes: {
          ...prev.panes,
          [paneId]: {
            ...pane,
            tabs: pane.tabs.map((tab) => (tab.id === tabId ? { ...tab, ...patch } : tab)),
          },
        },
      };
    });
  };

  const addExternalApp = () => {
    const newApp: ExternalAppConfig = {
      id: `app-${Date.now().toString(36)}`,
      name: '',
      executable: '',
      args: ['${pane-1.path}'],
      cwd: '${pane-1.path}',
      duplicatePolicy: 'skip_if_running',
      onPresetSwitch: 'keep',
      enabled: true,
    };
    setDraft((prev) => (prev ? { ...prev, externalApps: [...prev.externalApps, newApp] } : prev));
  };

  const updateExternalApp = (index: number, patch: Partial<ExternalAppConfig>) => {
    setDraft((prev) => {
      if (!prev) return prev;
      const nextApps = prev.externalApps.map((app, i) =>
        i === index ? { ...app, ...patch } : app,
      );
      return { ...prev, externalApps: nextApps };
    });
  };

  const removeExternalApp = (index: number) => {
    setDraft((prev) => {
      if (!prev) return prev;
      return {
        ...prev,
        externalApps: prev.externalApps.filter((_, i) => i !== index),
      };
    });
  };

  const runningTracked = trackedProcesses.filter((p) => p.running);

  return (
    <div className="qt-modal-backdrop" onMouseDown={handleClose}>
      <div
        className="qt-modal"
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="qt-modal__header">
          <h3>{t('preset.editorTitle')}</h3>
          <button type="button" className="qt-btn qt-btn--xs" onClick={handleClose}>
            ✕
          </button>
        </div>

        <div className="qt-modal__body">
          <div className="qt-field-row">
            <div className="qt-field">
              <label>{t('preset.name')}</label>
              <input
                type="text"
                className="qt-input"
                value={draft.name}
                onChange={(e) => setDraft({ ...draft, name: e.target.value })}
              />
            </div>
            <div className="qt-field">
              <label>{t('preset.description')}</label>
              <input
                type="text"
                className="qt-input"
                value={draft.description}
                onChange={(e) => setDraft({ ...draft, description: e.target.value })}
              />
            </div>
          </div>

          <label className="qt-checkbox">
            <input
              type="checkbox"
              checked={draft.trustedStartupCommands}
              onChange={(e) => setDraft({ ...draft, trustedStartupCommands: e.target.checked })}
            />
            {t('preset.trustedStartup')}
          </label>

          <div>
            <h4 className="qt-section-title">{t('preset.startupCommands')}</h4>
            <div className="qt-card">
              {Object.entries(draft.panes).map(([paneId, pane]) =>
                (pane?.tabs ?? []).map((tab, tabIdx) => (
                  <div key={`${paneId}-${tab.id}`} className="qt-field-row">
                    <span className="qt-cmd-preview-pane">
                      {paneId} #{tabIdx + 1} ({tab.activeView})
                    </span>
                    <input
                      type="text"
                      className="qt-input"
                      style={{ flex: 1 }}
                      value={tab.startupCommand ?? ''}
                      placeholder={t('preset.startupCmdPlaceholder')}
                      onChange={(e) =>
                        updateTabStartup(paneId, tab.id, {
                          startupCommand: e.target.value || null,
                        })
                      }
                    />
                    <label className="qt-checkbox">
                      <input
                        type="checkbox"
                        checked={tab.startupCommandWaitForPrompt}
                        onChange={(e) =>
                          updateTabStartup(paneId, tab.id, {
                            startupCommandWaitForPrompt: e.target.checked,
                          })
                        }
                      />
                      {t('preset.waitForPrompt')}
                    </label>
                  </div>
                )),
              )}
            </div>
          </div>

          <div>
            <div className="qt-field-row" style={{ justifyContent: 'space-between' }}>
              <h4 className="qt-section-title">{t('preset.externalApps')}</h4>
              <button type="button" className="qt-btn qt-btn--xs" onClick={addExternalApp}>
                {t('preset.addExternalApp')}
              </button>
            </div>

            {draft.externalApps.map((app, idx) => (
              <div key={app.id} className="qt-card" style={{ marginTop: 6 }}>
                <div className="qt-field-row">
                  <label className="qt-checkbox">
                    <input
                      type="checkbox"
                      checked={app.enabled}
                      onChange={(e) => updateExternalApp(idx, { enabled: e.target.checked })}
                    />
                  </label>
                  <input
                    type="text"
                    className="qt-input"
                    style={{ width: 130 }}
                    placeholder={t('preset.appName')}
                    value={app.name}
                    onChange={(e) => updateExternalApp(idx, { name: e.target.value })}
                  />
                  <input
                    type="text"
                    className="qt-input"
                    style={{ flex: 1 }}
                    placeholder={t('preset.appExecutable')}
                    value={app.executable}
                    onChange={(e) => updateExternalApp(idx, { executable: e.target.value })}
                  />
                  <button
                    type="button"
                    className="qt-btn qt-btn--xs qt-btn--danger"
                    onClick={() => removeExternalApp(idx)}
                  >
                    ✕
                  </button>
                </div>

                <div className="qt-field-row">
                  <input
                    type="text"
                    className="qt-input"
                    style={{ flex: 1 }}
                    placeholder={t('preset.appArgs')}
                    value={app.args.join(' ')}
                    onChange={(e) =>
                      updateExternalApp(idx, {
                        args: e.target.value.trim() ? e.target.value.trim().split(/\s+/) : [],
                      })
                    }
                  />
                  <input
                    type="text"
                    className="qt-input"
                    style={{ flex: 1 }}
                    placeholder={t('preset.appCwd')}
                    value={app.cwd ?? ''}
                    onChange={(e) =>
                      updateExternalApp(idx, { cwd: e.target.value.trim() || null })
                    }
                  />
                </div>

                <div className="qt-field-row">
                  <select
                    className="qt-select"
                    value={app.duplicatePolicy}
                    onChange={(e) =>
                      updateExternalApp(idx, {
                        duplicatePolicy: e.target.value as DuplicatePolicy,
                      })
                    }
                  >
                    <option value="skip_if_running">{t('preset.dupSkip')}</option>
                    <option value="allow_multiple">{t('preset.dupAllow')}</option>
                  </select>
                  <select
                    className="qt-select"
                    value={app.onPresetSwitch}
                    onChange={(e) =>
                      updateExternalApp(idx, {
                        onPresetSwitch: e.target.value as OnPresetSwitchPolicy,
                      })
                    }
                  >
                    <option value="keep">{t('preset.switchKeep')}</option>
                    <option value="close_graceful">{t('preset.switchGraceful')}</option>
                    <option value="terminate">{t('preset.switchTerminate')}</option>
                  </select>
                </div>
              </div>
            ))}
          </div>

          {runningTracked.length > 0 && (
            <div>
              <h4 className="qt-section-title">{t('preset.trackedProcesses')}</h4>
              <div className="qt-card">
                {runningTracked.map((proc) => (
                  <div
                    key={proc.pid}
                    className="qt-field-row"
                    style={{ justifyContent: 'space-between' }}
                  >
                    <span>
                      {proc.appName} (PID {proc.pid})
                    </span>
                    <div className="qt-field-row">
                      <button
                        type="button"
                        className="qt-btn qt-btn--xs"
                        onClick={() => onStopProcess(proc.pid, false)}
                      >
                        {t('preset.stopGraceful')}
                      </button>
                      <button
                        type="button"
                        className="qt-btn qt-btn--xs qt-btn--danger"
                        onClick={() => onStopProcess(proc.pid, true)}
                      >
                        {t('preset.stopForce')}
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>

        <div className="qt-modal__footer">
          <button type="button" className="qt-btn" onClick={handleClose}>
            {t('preset.cancel')}
          </button>
          <button
            type="button"
            className="qt-btn qt-btn--primary"
            disabled={!draft.name.trim()}
            onClick={() => onSave(draft)}
          >
            {t('preset.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
