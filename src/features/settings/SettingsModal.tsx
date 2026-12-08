import { useEffect, useState } from 'react';
import type {
  AppSettings,
  FileColorConfig,
  KeybindingOverridesFile,
} from '@/contracts/generated';
import { useBackendApi, useIsLiveBackend } from '@/shared/backend/useBackend';
import type { Translator } from '@/shared/i18n';
import { useSettingsStore } from '@/stores/settingsStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { useUiStore } from '@/stores/uiStore';
import { FavoritesSettingsTab } from './FavoritesSettingsTab';
import { FileColorsTab } from './FileColorsTab';
import { GeneralSettingsTab } from './GeneralSettingsTab';
import { ShellProfilesTab } from './ShellProfilesTab';
import { ShortcutsTab } from './ShortcutsTab';
import './settings.css';

type SettingsTabId = 'general' | 'favorites' | 'fileColors' | 'shortcuts' | 'shells';

interface SettingsModalProps {
  t: Translator;
}

export function SettingsModal({ t }: SettingsModalProps) {
  const api = useBackendApi();
  const isLiveBackend = useIsLiveBackend();
  const activeModal = useUiStore((s) => s.activeModal);
  const closeModal = useUiStore((s) => s.closeModal);
  const setNoticeBanner = useUiStore((s) => s.setNoticeBanner);

  const settings = useSettingsStore((s) => s.settings);
  const keybindings = useSettingsStore((s) => s.keybindings);
  const fileColors = useSettingsStore((s) => s.fileColors);
  const dataDir = useSettingsStore((s) => s.dataDir);
  const isPortable = useSettingsStore((s) => s.isPortable);
  const setSettings = useSettingsStore((s) => s.setSettings);
  const setKeybindings = useSettingsStore((s) => s.setKeybindings);
  const setFileColors = useSettingsStore((s) => s.setFileColors);
  const discoveredProfiles = useTerminalStore((s) => s.profiles);

  const [tab, setTab] = useState<SettingsTabId>('general');
  const [draftSettings, setDraftSettings] = useState<AppSettings>(settings);
  const [draftColors, setDraftColors] = useState<FileColorConfig>(fileColors);
  const [draftKeybindings, setDraftKeybindings] = useState<KeybindingOverridesFile>(keybindings);

  useEffect(() => {
    if (activeModal === 'settings') {
      setDraftSettings(structuredClone(settings));
      setDraftColors(structuredClone(fileColors));
      setDraftKeybindings(structuredClone(keybindings));
    }
  }, [activeModal, fileColors, keybindings, settings]);

  if (activeModal !== 'settings') {
    return null;
  }

  const handleSave = async () => {
    setSettings(draftSettings);
    setFileColors(draftColors);
    setKeybindings(draftKeybindings);

    if (isLiveBackend) {
      try {
        await Promise.all([
          api.settingsSave(draftSettings),
          api.fileColorsSave(draftColors),
          api.keybindingsSave(draftKeybindings),
        ]);
        const refreshedProfiles = await api.shellListProfiles();
        useTerminalStore.getState().setProfiles(refreshedProfiles);
      } catch (err) {
        setNoticeBanner({
          kind: 'error',
          message: err instanceof Error ? err.message : String(err),
        });
        return;
      }
    }

    setNoticeBanner({ kind: 'info', message: t('settings.saved') });
    closeModal();
  };

  return (
    <div className="qt-modal-backdrop" onMouseDown={closeModal}>
      <div
        className="qt-modal qt-settings-modal"
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="qt-modal__header">
          <h3>{t('settings.title')}</h3>
          <button type="button" className="qt-btn qt-btn--xs" onClick={closeModal}>
            ✕
          </button>
        </div>

        <div className="qt-settings-tabs" role="tablist">
          {(
            [
              ['general', 'settings.tabGeneral'],
              ['favorites', 'settings.tabFavorites'],
              ['fileColors', 'settings.tabFileColors'],
              ['shortcuts', 'settings.tabShortcuts'],
              ['shells', 'settings.tabShells'],
            ] as const
          ).map(([id, labelKey]) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={tab === id}
              className={`qt-settings-tab ${tab === id ? 'qt-settings-tab--active' : ''}`}
              onClick={() => setTab(id)}
            >
              {t(labelKey)}
            </button>
          ))}
        </div>

        <div className="qt-modal__body">
          {tab === 'general' && (
            <GeneralSettingsTab
              draft={draftSettings}
              dataDir={dataDir}
              isPortable={isPortable}
              t={t}
              onChange={setDraftSettings}
            />
          )}
          {tab === 'favorites' && (
            <FavoritesSettingsTab
              favorites={draftSettings.explorer.favorites}
              t={t}
              onChange={(favorites) =>
                setDraftSettings({
                  ...draftSettings,
                  explorer: { ...draftSettings.explorer, favorites },
                })
              }
            />
          )}
          {tab === 'fileColors' && (
            <FileColorsTab config={draftColors} t={t} onChange={setDraftColors} />
          )}
          {tab === 'shortcuts' && (
            <ShortcutsTab
              overridesFile={draftKeybindings}
              t={t}
              onChange={setDraftKeybindings}
            />
          )}
          {tab === 'shells' && (
            <ShellProfilesTab
              discoveredProfiles={discoveredProfiles}
              customProfiles={draftSettings.customShellProfiles}
              t={t}
              onChangeCustom={(customShellProfiles) =>
                setDraftSettings({ ...draftSettings, customShellProfiles })
              }
            />
          )}
        </div>

        <div className="qt-modal__footer">
          <button type="button" className="qt-btn" onClick={closeModal}>
            {t('settings.close')}
          </button>
          <button type="button" className="qt-btn qt-btn--primary" onClick={() => void handleSave()}>
            {t('settings.save')}
          </button>
        </div>
      </div>
    </div>
  );
}
