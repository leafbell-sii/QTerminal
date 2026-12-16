import { create } from 'zustand';
import type {
  AllConfigBundle,
  AppSettings,
  FileColorConfig,
  KeybindingOverridesFile,
  LocaleCode,
  ThemeMode,
  UiDensity,
} from '@/contracts/generated';
import { DEFAULT_FAVORITE_NODES, DEFAULT_FILE_COLOR_RULES } from '@/domain/explorer';

export type { ThemeMode, UiDensity };

export const DEFAULT_APP_SETTINGS: AppSettings = {
  schemaVersion: 2,
  locale: 'ko',
  theme: 'dark',
  uiDensity: 'compact',
  font: {
    uiFamily: 'Segoe UI Variable, Malgun Gothic, sans-serif',
    uiSizePx: 13,
    terminalFamily: 'Cascadia Mono, D2Coding, Consolas, monospace',
    terminalSizePx: 13,
    terminalLineHeight: 1.2,
  },
  explorer: {
    showHiddenFiles: false,
    defaultSortField: 'name',
    defaultSortOrder: 'asc',
    foldersFirst: true,
    enableFileColorCoding: true,
    favorites: DEFAULT_FAVORITE_NODES.map((n) => ({ ...n })),
    prioritizePinnedItems: true,
    pinnedItemsByDir: {},
    sortByDir: {},
    defaultViewMode: 'details',
    viewModeByDir: {},
  },
  terminal: {
    defaultShellProfileId: 'auto:pwsh',
    keepAliveOnSwitchDefault: true,
    scrollbackLines: 5000,
    enableOscCwdSync: true,
    confirmBeforeRunUntrustedStartupCmd: true,
    cursorStyle: 'block',
    cursorBlink: true,
    notifyOnCommandComplete: true,
    notifyMinDurationSecs: 5,
    notifyOnBellAndOsc: true,
    notifyDesktopToast: true,
  },
  startup: {
    restoreLastSession: true,
    defaultPresetId: null,
  },
  customShellProfiles: [],
};

export const DEFAULT_FILE_COLOR_CONFIG: FileColorConfig = {
  schemaVersion: 2,
  rules: [...DEFAULT_FILE_COLOR_RULES],
};

export const DEFAULT_KEYBINDING_OVERRIDES: KeybindingOverridesFile = {
  schemaVersion: 1,
  overrides: {},
};

interface SettingsState {
  locale: LocaleCode;
  theme: ThemeMode;
  density: UiDensity;
  settings: AppSettings;
  keybindings: KeybindingOverridesFile;
  fileColors: FileColorConfig;
  dataDir: string;
  isPortable: boolean;
  hydrated: boolean;

  hydrateBundle: (bundle: AllConfigBundle) => void;
  setSettings: (settings: AppSettings) => void;
  setKeybindings: (keybindings: KeybindingOverridesFile) => void;
  setFileColors: (fileColors: FileColorConfig) => void;
  setLocale: (locale: LocaleCode) => void;
  toggleLocale: () => void;
  setTheme: (theme: ThemeMode) => void;
  toggleTheme: () => void;
  setDensity: (density: UiDensity) => void;
}

export const useSettingsStore = create<SettingsState>((set) => ({
  locale: DEFAULT_APP_SETTINGS.locale,
  theme: DEFAULT_APP_SETTINGS.theme,
  density: DEFAULT_APP_SETTINGS.uiDensity,
  settings: DEFAULT_APP_SETTINGS,
  keybindings: DEFAULT_KEYBINDING_OVERRIDES,
  fileColors: DEFAULT_FILE_COLOR_CONFIG,
  dataDir: '',
  isPortable: false,
  hydrated: false,

  hydrateBundle: (bundle) =>
    set({
      settings: bundle.settings,
      locale: bundle.settings.locale,
      theme: bundle.settings.theme,
      density: bundle.settings.uiDensity,
      keybindings: bundle.keybindings,
      fileColors: bundle.fileColors,
      dataDir: bundle.dataDir,
      isPortable: bundle.isPortable,
      hydrated: true,
    }),

  setSettings: (settings) =>
    set({
      settings,
      locale: settings.locale,
      theme: settings.theme,
      density: settings.uiDensity,
    }),

  setKeybindings: (keybindings) => set({ keybindings }),

  setFileColors: (fileColors) => set({ fileColors }),

  setLocale: (locale) =>
    set((state) => ({
      locale,
      settings: { ...state.settings, locale },
    })),

  toggleLocale: () =>
    set((state) => {
      const next: LocaleCode = state.locale === 'ko' ? 'en' : 'ko';
      return {
        locale: next,
        settings: { ...state.settings, locale: next },
      };
    }),

  setTheme: (theme) =>
    set((state) => ({
      theme,
      settings: { ...state.settings, theme },
    })),

  toggleTheme: () =>
    set((state) => {
      const next: ThemeMode = state.theme === 'dark' ? 'light' : 'dark';
      return {
        theme: next,
        settings: { ...state.settings, theme: next },
      };
    }),

  setDensity: (density) =>
    set((state) => ({
      density,
      settings: { ...state.settings, uiDensity: density },
    })),
}));
