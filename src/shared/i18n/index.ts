import type { AppError } from '@/contracts/generated';
import en from './locales/en.json';
import ko from './locales/ko.json';

export type Locale = 'ko' | 'en';
export type TranslationKey = keyof typeof ko;

// Compile-time bidirectional key parity checks between ko.json and en.json.
const enCatalog = en satisfies Record<TranslationKey, string>;
const koCatalog = ko satisfies Record<keyof typeof en, string>;

const CATALOGS: Record<Locale, Record<TranslationKey, string>> = {
  ko: koCatalog,
  en: enCatalog,
};

export type TranslationParams = Record<string, string | number>;

function interpolate(template: string, params?: TranslationParams): string {
  if (!params) {
    return template;
  }
  return template.replace(/\{([a-zA-Z0-9_.-]+)\}/g, (match, token: string) => {
    const replacement = params[token];
    return replacement !== undefined ? String(replacement) : match;
  });
}

export function isTranslationKey(key: string): key is TranslationKey {
  return Object.prototype.hasOwnProperty.call(koCatalog, key);
}

export function translate(
  locale: Locale,
  key: TranslationKey,
  params?: TranslationParams,
): string {
  const catalog = CATALOGS[locale];
  const template = catalog[key];
  return interpolate(template, params);
}

export function translateAppError(locale: Locale, error: AppError): string {
  if (isTranslationKey(error.messageKey)) {
    return translate(locale, error.messageKey, error.params);
  }
  return error.detail ?? error.messageKey;
}

export function createTranslator(locale: Locale) {
  return (key: TranslationKey, params?: TranslationParams): string =>
    translate(locale, key, params);
}

export type Translator = ReturnType<typeof createTranslator>;
