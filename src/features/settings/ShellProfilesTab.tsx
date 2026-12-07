import type { ShellKind, ShellProfile } from '@/contracts/generated';
import type { Translator } from '@/shared/i18n';

interface ShellProfilesTabProps {
  discoveredProfiles: ShellProfile[];
  customProfiles: ShellProfile[];
  t: Translator;
  onChangeCustom: (next: ShellProfile[]) => void;
}

export function ShellProfilesTab({
  discoveredProfiles,
  customProfiles,
  t,
  onChangeCustom,
}: ShellProfilesTabProps) {
  const autoProfiles = discoveredProfiles.filter((p) => p.autoDiscovered);

  const addCustom = () => {
    const profile: ShellProfile = {
      id: `custom:${Date.now().toString(36)}`,
      name: 'Custom Shell',
      kind: 'custom',
      executable: 'cmd.exe',
      args: [],
      env: {},
      defaultElevated: false,
      autoDiscovered: false,
    };
    onChangeCustom([...customProfiles, profile]);
  };

  const updateCustom = (idx: number, patch: Partial<ShellProfile>) => {
    onChangeCustom(customProfiles.map((p, i) => (i === idx ? { ...p, ...patch } : p)));
  };

  const removeCustom = (idx: number) => {
    onChangeCustom(customProfiles.filter((_, i) => i !== idx));
  };

  return (
    <div className="qt-settings-grid">
      <div>
        <h4 className="qt-section-title">{t('settings.shellsAuto')}</h4>
        <div className="qt-card">
          {autoProfiles.length === 0 ? (
            <span className="qt-modal__desc">{t('terminal.noShells')}</span>
          ) : (
            autoProfiles.map((p) => (
              <div key={p.id} className="qt-field-row" style={{ justifyContent: 'space-between' }}>
                <span>{p.name}</span>
                <code className="qt-cmd-preview-pane">{p.executable}</code>
              </div>
            ))
          )}
        </div>
      </div>

      <div>
        <div className="qt-field-row" style={{ justifyContent: 'space-between' }}>
          <h4 className="qt-section-title">{t('settings.shellsCustom')}</h4>
          <button type="button" className="qt-btn qt-btn--xs" onClick={addCustom}>
            {t('settings.shellsAdd')}
          </button>
        </div>

        {customProfiles.map((profile, idx) => (
          <div key={profile.id} className="qt-card" style={{ marginTop: 6 }}>
            <div className="qt-field-row">
              <input
                type="text"
                className="qt-input"
                style={{ width: 130 }}
                placeholder={t('settings.shellsName')}
                value={profile.name}
                onChange={(e) => updateCustom(idx, { name: e.target.value })}
              />
              <select
                className="qt-select"
                value={profile.kind}
                onChange={(e) => updateCustom(idx, { kind: e.target.value as ShellKind })}
              >
                <option value="custom">custom</option>
                <option value="pwsh">pwsh</option>
                <option value="windows_powershell">windows_powershell</option>
                <option value="cmd">cmd</option>
                <option value="git_bash">git_bash</option>
                <option value="wsl">wsl</option>
              </select>
              <input
                type="text"
                className="qt-input"
                style={{ flex: 1 }}
                placeholder={t('settings.shellsExecutable')}
                value={profile.executable}
                onChange={(e) => updateCustom(idx, { executable: e.target.value })}
              />
              <button
                type="button"
                className="qt-btn qt-btn--xs qt-btn--danger"
                onClick={() => removeCustom(idx)}
              >
                ✕
              </button>
            </div>
            <div className="qt-field-row">
              <input
                type="text"
                className="qt-input"
                style={{ flex: 1 }}
                placeholder={t('settings.shellsArgs')}
                value={profile.args.join(' ')}
                onChange={(e) =>
                  updateCustom(idx, {
                    args: e.target.value.trim() ? e.target.value.trim().split(/\s+/) : [],
                  })
                }
              />
              <label className="qt-checkbox">
                <input
                  type="checkbox"
                  checked={profile.defaultElevated}
                  onChange={(e) => updateCustom(idx, { defaultElevated: e.target.checked })}
                />
                {t('settings.shellsAdmin')}
              </label>
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
