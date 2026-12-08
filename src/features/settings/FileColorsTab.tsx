import type { EntryKind, FileColorConfig, FileColorRule } from '@/contracts/generated';
import { DEFAULT_FILE_COLOR_RULES } from '@/domain/explorer';
import type { Translator } from '@/shared/i18n';

interface FileColorsTabProps {
  config: FileColorConfig;
  t: Translator;
  onChange: (next: FileColorConfig) => void;
}

export function FileColorsTab({ config, t, onChange }: FileColorsTabProps) {
  const updateRule = (idx: number, patch: Partial<FileColorRule>) => {
    onChange({
      ...config,
      rules: config.rules.map((r, i) => (i === idx ? { ...r, ...patch } : r)),
    });
  };

  const addRule = () => {
    const rule: FileColorRule = {
      id: `rule-${Date.now().toString(36)}`,
      label: 'Custom',
      entryKind: 'file',
      extensions: ['log'],
      color: '#61AFEF',
      bold: false,
      enabled: true,
    };
    onChange({ ...config, rules: [...config.rules, rule] });
  };

  const removeRule = (idx: number) => {
    onChange({ ...config, rules: config.rules.filter((_, i) => i !== idx) });
  };

  const resetDefaults = () => {
    onChange({ schemaVersion: 2, rules: [...DEFAULT_FILE_COLOR_RULES] });
  };

  return (
    <div className="qt-settings-grid">
      <div className="qt-field-row" style={{ justifyContent: 'space-between' }}>
        <button type="button" className="qt-btn qt-btn--xs" onClick={addRule}>
          {t('settings.colorsAdd')}
        </button>
        <button type="button" className="qt-btn qt-btn--xs" onClick={resetDefaults}>
          {t('settings.colorsReset')}
        </button>
      </div>

      {config.rules.map((rule, idx) => (
        <div key={rule.id} className="qt-card">
          <div className="qt-field-row">
            <input
              type="checkbox"
              checked={rule.enabled}
              onChange={(e) => updateRule(idx, { enabled: e.target.checked })}
            />
            <input
              type="color"
              value={rule.color}
              onChange={(e) => updateRule(idx, { color: e.target.value })}
              style={{ width: 28, height: 24, border: 'none', background: 'transparent' }}
            />
            <input
              type="text"
              className="qt-input"
              style={{ width: 120 }}
              placeholder={t('settings.colorsLabel')}
              value={rule.label}
              onChange={(e) => updateRule(idx, { label: e.target.value })}
            />
            <select
              className="qt-select"
              value={rule.entryKind}
              onChange={(e) => updateRule(idx, { entryKind: e.target.value as EntryKind })}
            >
              <option value="file">file</option>
              <option value="directory">directory</option>
              <option value="symlink">symlink</option>
            </select>
            <input
              type="text"
              className="qt-input"
              style={{ flex: 1 }}
              disabled={rule.entryKind === 'directory'}
              placeholder={t('settings.colorsExtensions')}
              value={rule.extensions.join(', ')}
              onChange={(e) =>
                updateRule(idx, {
                  extensions: e.target.value
                    .split(',')
                    .map((s) => s.trim().toLowerCase())
                    .filter(Boolean),
                })
              }
            />
            <label className="qt-checkbox">
              <input
                type="checkbox"
                checked={rule.bold}
                onChange={(e) => updateRule(idx, { bold: e.target.checked })}
              />
              {t('settings.colorsBold')}
            </label>
            <button
              type="button"
              className="qt-btn qt-btn--xs qt-btn--danger"
              onClick={() => removeRule(idx)}
            >
              ✕
            </button>
          </div>
        </div>
      ))}
    </div>
  );
}
