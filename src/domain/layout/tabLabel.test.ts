import { describe, expect, it } from 'vitest';
import {
  DEFAULT_TERMINAL_TAB_LABEL,
  resolvePaneTabLabel,
  resolvePaneTabTooltip,
} from './tabLabel';

describe('resolvePaneTabLabel', () => {
  it('uses "Terminal" as the default label for terminal tabs instead of shell profile id', () => {
    expect(
      resolvePaneTabLabel({ activeView: 'terminal', path: 'C:\\Projects\\app', customTitle: null }),
    ).toBe(DEFAULT_TERMINAL_TAB_LABEL);
  });

  it('displays detected running program title (e.g. Claude Code / Antigravity) in terminal view', () => {
    expect(
      resolvePaneTabLabel(
        { activeView: 'terminal', path: 'C:\\Projects\\app', customTitle: null },
        'Claude Code',
      ),
    ).toBe('Claude Code');

    expect(
      resolvePaneTabLabel(
        { activeView: 'terminal', path: 'C:\\Projects\\app', customTitle: null },
        'Antigravity',
      ),
    ).toBe('Antigravity');
  });

  it('prioritizes customTitle over running app title and explorer folder name', () => {
    expect(
      resolvePaneTabLabel(
        { activeView: 'terminal', path: 'C:\\Projects\\app', customTitle: 'API 서버' },
        'Claude Code',
      ),
    ).toBe('API 서버');

    expect(
      resolvePaneTabLabel(
        { activeView: 'explorer', path: 'C:\\Projects\\app', customTitle: 'API 서버' },
        null,
      ),
    ).toBe('API 서버');
  });

  it('uses leaf folder name in explorer view when no customTitle is set', () => {
    expect(
      resolvePaneTabLabel({ activeView: 'explorer', path: 'C:\\Projects\\QTerminal' }),
    ).toBe('QTerminal');
    expect(resolvePaneTabLabel({ activeView: 'explorer', path: 'C:\\' })).toBe('C:\\');
  });

  it('builds descriptive tooltip with shell name and path', () => {
    expect(
      resolvePaneTabTooltip(
        { activeView: 'terminal', path: 'C:\\Projects\\app', customTitle: null },
        'Antigravity',
        'PowerShell 7',
      ),
    ).toBe('Antigravity · PowerShell 7 · C:\\Projects\\app');
  });
});
