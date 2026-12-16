import type {
  AppSettings,
  CursorStyle,
  LocaleCode,
  SortField,
  SortOrder,
  ThemeMode,
  UiDensity,
} from '@/contracts/generated';
import type { Translator } from '@/shared/i18n';

interface GeneralSettingsTabProps {
  draft: AppSettings;
  dataDir: string;
  isPortable: boolean;
  t: Translator;
  onChange: (next: AppSettings) => void;
}

export function GeneralSettingsTab({
  draft,
  dataDir,
  isPortable,
  t,
  onChange,
}: GeneralSettingsTabProps) {
  return (
    <div className="qt-settings-grid">
      <div className="qt-field-row">
        <div className="qt-field">
          <label>{t('settings.locale')}</label>
          <select
            className="qt-select"
            value={draft.locale}
            onChange={(e) => onChange({ ...draft, locale: e.target.value as LocaleCode })}
          >
            <option value="ko">한국어 (ko)</option>
            <option value="en">English (en)</option>
          </select>
        </div>

        <div className="qt-field">
          <label>{t('settings.theme')}</label>
          <select
            className="qt-select"
            value={draft.theme}
            onChange={(e) => onChange({ ...draft, theme: e.target.value as ThemeMode })}
          >
            <option value="dark">{t('toolbar.themeDark')}</option>
            <option value="light">{t('toolbar.themeLight')}</option>
          </select>
        </div>

        <div className="qt-field">
          <label>{t('settings.density')}</label>
          <select
            className="qt-select"
            value={draft.uiDensity}
            onChange={(e) => onChange({ ...draft, uiDensity: e.target.value as UiDensity })}
          >
            <option value="compact">{t('settings.densityCompact')}</option>
            <option value="comfortable">{t('settings.densityComfortable')}</option>
          </select>
        </div>
      </div>

      <div className="qt-field-row">
        <div className="qt-field" style={{ flex: 2 }}>
          <label>{t('settings.uiFont')}</label>
          <input
            type="text"
            className="qt-input"
            value={draft.font.uiFamily}
            onChange={(e) =>
              onChange({ ...draft, font: { ...draft.font, uiFamily: e.target.value } })
            }
          />
        </div>
        <div className="qt-field">
          <label>{t('settings.uiFontSize')}</label>
          <input
            type="number"
            min={10}
            max={20}
            className="qt-input"
            value={draft.font.uiSizePx}
            onChange={(e) =>
              onChange({
                ...draft,
                font: { ...draft.font, uiSizePx: Number(e.target.value) || 13 },
              })
            }
          />
        </div>
      </div>

      <div className="qt-field-row">
        <div className="qt-field" style={{ flex: 2 }}>
          <label>{t('settings.termFont')}</label>
          <input
            type="text"
            className="qt-input"
            value={draft.font.terminalFamily}
            onChange={(e) =>
              onChange({ ...draft, font: { ...draft.font, terminalFamily: e.target.value } })
            }
          />
        </div>
        <div className="qt-field">
          <label>{t('settings.termFontSize')}</label>
          <input
            type="number"
            min={10}
            max={24}
            className="qt-input"
            value={draft.font.terminalSizePx}
            onChange={(e) =>
              onChange({
                ...draft,
                font: { ...draft.font, terminalSizePx: Number(e.target.value) || 13 },
              })
            }
          />
        </div>
        <div className="qt-field">
          <label>{t('settings.termLineHeight')}</label>
          <input
            type="number"
            step={0.1}
            min={1}
            max={2}
            className="qt-input"
            value={draft.font.terminalLineHeight}
            onChange={(e) =>
              onChange({
                ...draft,
                font: { ...draft.font, terminalLineHeight: Number(e.target.value) || 1.2 },
              })
            }
          />
        </div>
      </div>

      <div className="qt-field-row">
        <div className="qt-field">
          <label>{t('settings.scrollback')}</label>
          <input
            type="number"
            min={500}
            max={50000}
            step={500}
            className="qt-input"
            value={draft.terminal.scrollbackLines}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: { ...draft.terminal, scrollbackLines: Number(e.target.value) || 5000 },
              })
            }
          />
        </div>
        <div className="qt-field">
          <label>{t('settings.cursorStyle')}</label>
          <select
            className="qt-select"
            value={draft.terminal.cursorStyle}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: { ...draft.terminal, cursorStyle: e.target.value as CursorStyle },
              })
            }
          >
            <option value="block">Block</option>
            <option value="bar">Bar</option>
            <option value="underline">Underline</option>
          </select>
        </div>
      </div>

      <div className="qt-field-row">
        <div className="qt-field">
          <label>{t('settings.defaultSortField')}</label>
          <select
            className="qt-select"
            value={draft.explorer.defaultSortField}
            onChange={(e) =>
              onChange({
                ...draft,
                explorer: { ...draft.explorer, defaultSortField: e.target.value as SortField },
              })
            }
          >
            <option value="name">{t('explorer.colName')}</option>
            <option value="modified">{t('explorer.colModified')}</option>
            <option value="size">{t('explorer.colSize')}</option>
            <option value="type">{t('explorer.colExt')}</option>
          </select>
        </div>
        <div className="qt-field">
          <label>{t('settings.defaultSortOrder')}</label>
          <select
            className="qt-select"
            value={draft.explorer.defaultSortOrder}
            onChange={(e) =>
              onChange({
                ...draft,
                explorer: { ...draft.explorer, defaultSortOrder: e.target.value as SortOrder },
              })
            }
          >
            <option value="asc">{t('settings.sortOrderAsc')}</option>
            <option value="desc">{t('settings.sortOrderDesc')}</option>
          </select>
        </div>
      </div>

      <div className="qt-card">
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.terminal.cursorBlink}
            onChange={(e) =>
              onChange({ ...draft, terminal: { ...draft.terminal, cursorBlink: e.target.checked } })
            }
          />
          {t('settings.cursorBlink')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.terminal.enableOscCwdSync}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: { ...draft.terminal, enableOscCwdSync: e.target.checked },
              })
            }
          />
          {t('settings.oscSync')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.terminal.keepAliveOnSwitchDefault}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: { ...draft.terminal, keepAliveOnSwitchDefault: e.target.checked },
              })
            }
          />
          {t('settings.keepAliveDefault')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.terminal.confirmBeforeRunUntrustedStartupCmd}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: {
                  ...draft.terminal,
                  confirmBeforeRunUntrustedStartupCmd: e.target.checked,
                },
              })
            }
          />
          {t('settings.confirmUntrusted')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.terminal.notifyOnCommandComplete ?? true}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: { ...draft.terminal, notifyOnCommandComplete: e.target.checked },
              })
            }
          />
          {t('settings.notifyCommandComplete')}
        </label>
        <div className="qt-field-row" style={{ marginTop: 4, marginBottom: 4 }}>
          <div className="qt-field">
            <label>{t('settings.notifyMinDurationSecs')}</label>
            <input
              type="number"
              min={0}
              max={600}
              className="qt-input"
              value={draft.terminal.notifyMinDurationSecs ?? 5}
              onChange={(e) =>
                onChange({
                  ...draft,
                  terminal: {
                    ...draft.terminal,
                    notifyMinDurationSecs: Math.max(0, Number(e.target.value) || 0),
                  },
                })
              }
            />
          </div>
        </div>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.terminal.notifyOnBellAndOsc ?? true}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: { ...draft.terminal, notifyOnBellAndOsc: e.target.checked },
              })
            }
          />
          {t('settings.notifyBellAndOsc')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.terminal.notifyDesktopToast ?? true}
            onChange={(e) =>
              onChange({
                ...draft,
                terminal: { ...draft.terminal, notifyDesktopToast: e.target.checked },
              })
            }
          />
          {t('settings.notifyDesktopToast')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.explorer.enableFileColorCoding}
            onChange={(e) =>
              onChange({
                ...draft,
                explorer: { ...draft.explorer, enableFileColorCoding: e.target.checked },
              })
            }
          />
          {t('settings.enableFileColors')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.explorer.foldersFirst}
            onChange={(e) =>
              onChange({
                ...draft,
                explorer: { ...draft.explorer, foldersFirst: e.target.checked },
              })
            }
          />
          {t('settings.foldersFirst')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.explorer.prioritizePinnedItems ?? true}
            onChange={(e) =>
              onChange({
                ...draft,
                explorer: { ...draft.explorer, prioritizePinnedItems: e.target.checked },
              })
            }
          />
          {t('settings.prioritizePinnedItems')}
        </label>
        <label className="qt-checkbox">
          <input
            type="checkbox"
            checked={draft.startup.restoreLastSession}
            onChange={(e) =>
              onChange({
                ...draft,
                startup: { ...draft.startup, restoreLastSession: e.target.checked },
              })
            }
          />
          {t('settings.restoreSession')}
        </label>
      </div>

      {dataDir && (
        <div className="qt-settings-meta">
          <span>
            {t('settings.dataDir')}: <code>{dataDir}</code>
          </span>
          {isPortable && <span className="qt-badge">{t('status.portable')}</span>}
        </div>
      )}
    </div>
  );
}
