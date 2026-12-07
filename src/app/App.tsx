import { useEffect, useState } from 'react';
import { isTauriRuntime, tauriBackend } from '@/adapters/tauri/tauriBackend';
import type { BackendApi } from '@/contracts/backendApi';
import type { AppHealthDto } from '@/contracts/generated';
import { formatBuildMode } from '@/domain/system/health';
import { createTranslator } from '@/shared/i18n';
import { useSettingsStore } from '@/stores/settingsStore';
import './App.css';

interface AppProps {
  backend?: BackendApi;
}

export function App({ backend = tauriBackend }: AppProps) {
  const locale = useSettingsStore((state) => state.locale);
  const theme = useSettingsStore((state) => state.theme);
  const density = useSettingsStore((state) => state.density);
  const toggleLocale = useSettingsStore((state) => state.toggleLocale);
  const toggleTheme = useSettingsStore((state) => state.toggleTheme);

  const [health, setHealth] = useState<AppHealthDto | null>(null);
  const [checkedBackend, setCheckedBackend] = useState(false);

  const t = createTranslator(locale);

  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    document.documentElement.dataset.density = density;
    document.documentElement.lang = locale;
  }, [theme, density, locale]);

  useEffect(() => {
    let active = true;
    if (!isTauriRuntime() && backend === tauriBackend) {
      setCheckedBackend(true);
      return;
    }

    backend
      .getSystemHealth()
      .then((result) => {
        if (active) {
          setHealth(result);
          setCheckedBackend(true);
        }
      })
      .catch(() => {
        if (active) {
          setCheckedBackend(true);
        }
      });

    return () => {
      active = false;
    };
  }, [backend]);

  const statusText = !checkedBackend
    ? t('status.loading')
    : health
      ? t('status.backendConnected', {
          version: `${health.appVersion}-${formatBuildMode(health)}`,
          platform: health.platform,
        })
      : t('status.backendOffline');

  return (
    <div className="app-shell">
      <header className="app-toolbar">
        <div className="app-toolbar__brand">{t('app.title')}</div>
        <div className="app-toolbar__actions">
          <button type="button" className="app-toolbar__button" onClick={toggleTheme}>
            {theme === 'dark' ? t('toolbar.themeDark') : t('toolbar.themeLight')}
          </button>
          <button type="button" className="app-toolbar__button" onClick={toggleLocale}>
            {t('toolbar.localeToggle')}
          </button>
        </div>
      </header>

      <main className="app-workspace">
        <section className="app-card">
          <h1 className="app-card__title">{t('app.phaseReady')}</h1>
          <p className="app-card__subtitle">{t('app.subtitle')}</p>
          <p className="app-card__status">{statusText}</p>
        </section>
      </main>

      <footer className="app-statusbar">
        <span>{statusText}</span>
        <span>{t('pane.toggleModeHint')}</span>
      </footer>
    </div>
  );
}

export default App;
