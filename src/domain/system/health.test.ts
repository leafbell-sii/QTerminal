import { describe, expect, it } from 'vitest';
import type { AppHealthDto } from '@/contracts/generated';
import { formatBuildMode, isSupportedProtocol } from './health';

describe('domain/system/health', () => {
  const sample: AppHealthDto = {
    appVersion: '0.1.0',
    protocolVersion: 1,
    platform: 'windows-x86_64',
    debugBuild: true,
  };

  it('derives build mode string cleanly', () => {
    expect(formatBuildMode(sample)).toBe('debug');
    expect(formatBuildMode({ ...sample, debugBuild: false })).toBe('release');
  });

  it('checks expected protocol version', () => {
    expect(isSupportedProtocol(sample, 1)).toBe(true);
    expect(isSupportedProtocol(sample, 2)).toBe(false);
  });
});
