import { afterEach, describe, expect, it, vi } from 'vitest';

const pasteMock = vi.fn();
const selectionMock = vi.fn(() => 'selected text');

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    cols = 80;
    rows = 24;
    options: Record<string, unknown> = {};
    loadAddon() {}
    open(el: HTMLElement) {
      const ta = document.createElement('textarea');
      ta.className = 'xterm-helper-textarea';
      el.appendChild(ta);
    }
    onData() {
      return { dispose: () => {} };
    }
    onResize() {
      return { dispose: () => {} };
    }
    write() {}
    focus() {}
    dispose() {}
    getSelection() {
      return selectionMock();
    }
    paste(text: string) {
      pasteMock(text);
    }
  }
  return { Terminal: MockTerminal };
});

vi.mock('@xterm/addon-fit', () => ({
  FitAddon: class {
    fit() {}
  },
}));

vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class {
    onContextLoss() {}
    dispose() {}
  },
}));

import { TerminalInstancePool } from './TerminalInstancePool';

describe('TerminalInstancePool single-paste regression', () => {
  afterEach(() => {
    pasteMock.mockReset();
    vi.restoreAllMocks();
  });

  it('pastes once and suppresses a duplicate native paste event fired in the same gesture', async () => {
    const readText = vi.fn().mockResolvedValue('abcd');
    const writeText = vi.fn().mockResolvedValue(undefined);
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { readText, writeText },
    });

    const pool = new TerminalInstancePool();
    const container = document.createElement('div');
    document.body.appendChild(container);
    pool.mount('sess-1', container, { onData: () => {}, onResize: () => {} });

    const textarea = container.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea');
    expect(textarea).not.toBeNull();

    const xtermNativePasteListener = vi.fn();
    textarea!.addEventListener('paste', xtermNativePasteListener);

    // Programmatic paste via Ctrl+Shift+V command
    const pastePromise = pool.pasteFromClipboard('sess-1');

    // Simulate Chromium/WebView2 firing a duplicate native paste event during the same gesture
    const duplicateNativePaste = new Event('paste', { bubbles: true, cancelable: true });
    textarea!.dispatchEvent(duplicateNativePaste);
    await pastePromise;

    expect(pasteMock).toHaveBeenCalledTimes(1);
    expect(pasteMock).toHaveBeenCalledWith('abcd');
    expect(duplicateNativePaste.defaultPrevented).toBe(true);
    expect(xtermNativePasteListener).not.toHaveBeenCalled();

    // A later independent native paste (e.g. right-click Paste) is NOT blocked
    const independentNativePaste = new Event('paste', { bubbles: true, cancelable: true });
    textarea!.dispatchEvent(independentNativePaste);
    expect(independentNativePaste.defaultPrevented).toBe(false);
    expect(xtermNativePasteListener).toHaveBeenCalledTimes(1);

    // Copy selection works cleanly
    expect(pool.copySelection('sess-1')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('selected text');

    pool.destroy('sess-1');
    container.remove();
  });
});
