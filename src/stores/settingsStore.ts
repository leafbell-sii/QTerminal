import { create } from 'zustand';
import type { Locale } from '@/shared/i18n';

export type ThemeMode = 'dark' | 'light';
export type UiDensity = 'compact' | 'comfortable';

interface SettingsState {
  locale: Locale;
  theme: ThemeMode;
  density: UiDensity;
  setLocale: (locale: Locale) => void;
  toggleLocale: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setDensity: (density: UiDensity) => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  locale: 'ko',
  theme: 'dark',
  density: 'compact',
  setLocale: (locale) => set({ locale }),
  toggleLocale: () =>
    set((state) => ({
      locale: state.locale === 'ko' ? 'en' : 'ko',
    })),
  setTheme: (theme) => set({ theme }),
  toggleTheme: () =>
    set((state) => ({
      theme: state.theme === 'dark' ? 'light' : 'dark',
    })),
  setDensity: (density) => set({ density }),
}));
