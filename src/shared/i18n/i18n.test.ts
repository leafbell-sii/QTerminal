import { describe, expect, it } from 'vitest';
import type { AppError } from '@/contracts/generated';
import en from './locales/en.json';
import ko from './locales/ko.json';
import { createTranslator, translate, translateAppError } from './index';

describe('i18n', () => {
  it('keeps ko.json and en.json keys strictly identical', () => {
    const koKeys = Object.keys(ko).sort();
    const enKeys = Object.keys(en).sort();
    expect(enKeys).toEqual(koKeys);
  });

  it('interpolates parameters in both ko and en locales', () => {
    expect(
      translate('ko', 'status.backendConnected', { version: '0.1.0', platform: 'windows-x86_64' }),
    ).toBe('백엔드 연결됨 · v0.1.0 (windows-x86_64)');

    expect(
      translate('en', 'status.backendConnected', { version: '0.1.0', platform: 'windows-x86_64' }),
    ).toBe('Backend ready · v0.1.0 (windows-x86_64)');
  });

  it('translates backend AppError using messageKey and params', () => {
    const err: AppError = {
      code: 'NOT_FOUND',
      messageKey: 'error.notFound',
      params: { path: 'C:\\missing' },
    };

    expect(translateAppError('ko', err)).toBe('대상을 찾을 수 없습니다: C:\\missing');
    expect(translateAppError('en', err)).toBe('Target not found: C:\\missing');
  });

  it('falls back to detail when AppError messageKey is unknown', () => {
    const err: AppError = {
      code: 'INTERNAL_ERROR',
      messageKey: 'error.unknownCustom',
      detail: 'Raw OS failure',
    };

    expect(translateAppError('en', err)).toBe('Raw OS failure');
  });

  it('creates a locale-bound translator helper', () => {
    const t = createTranslator('en');
    expect(t('app.title')).toBe('QTerminal');
  });
});
