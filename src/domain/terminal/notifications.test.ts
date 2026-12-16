import { describe, expect, it } from 'vitest';
import type { TerminalNotificationEvent } from '@/contracts/generated';
import {
  formatNotificationDuration,
  formatTerminalNotificationText,
  shouldEmitTerminalNotification,
} from './notifications';

const baseEvent: TerminalNotificationEvent = {
  sessionId: 'bg-1',
  shellKind: 'pwsh',
  cwd: 'C:\\Projects\\QTerminal',
  kind: 'commandCompleted',
  exitCode: 0,
  durationMs: 6200,
  timestampMs: 1_700_000_000_000,
};

describe('terminal notifications domain', () => {
  it('filters command completions by minimum duration and toggle settings', () => {
    expect(
      shouldEmitTerminalNotification(baseEvent, {
        notifyOnCommandComplete: true,
        notifyMinDurationSecs: 5,
        notifyOnBellAndOsc: true,
      }),
    ).toBe(true);

    expect(
      shouldEmitTerminalNotification(
        { ...baseEvent, durationMs: 2500 },
        {
          notifyOnCommandComplete: true,
          notifyMinDurationSecs: 5,
          notifyOnBellAndOsc: true,
        },
      ),
    ).toBe(false);

    expect(
      shouldEmitTerminalNotification(
        { ...baseEvent, kind: 'bell' },
        {
          notifyOnCommandComplete: false,
          notifyMinDurationSecs: 5,
          notifyOnBellAndOsc: true,
        },
      ),
    ).toBe(true);
  });

  it('formats durations and titles cleanly in Korean and English', () => {
    expect(formatNotificationDuration(65_000, 'ko')).toBe('1분 5초');
    expect(formatNotificationDuration(65_000, 'en')).toBe('1m 5s');

    const ko = formatTerminalNotificationText(baseEvent, 'ko');
    expect(ko.title).toContain('QTerminal');
    expect(ko.body).toContain('6초');
    expect(ko.body).toContain('0');

    const osc = formatTerminalNotificationText(
      { ...baseEvent, kind: 'oscAlert', title: 'Claude', body: 'Ready for input' },
      'en',
    );
    expect(osc).toEqual({ title: 'Claude', body: 'Ready for input' });
  });
});
