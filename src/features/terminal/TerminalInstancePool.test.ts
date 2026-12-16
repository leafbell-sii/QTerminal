import { afterEach, describe, expect, it, vi } from 'vitest';

const pasteMock = vi.fn();
const selectionMock = vi.fn(() => 'selected text');
const focusMock = vi.fn();
const scrollToBottomMock = vi.fn();
const scrollToLineMock = vi.fn();
const fitMock = vi.fn();
let proposedSize: { cols: number; rows: number } | undefined = { cols: 80, rows: 24 };
let mockBufferState = { viewportY: 120, baseY: 120 };

vi.mock('@xterm/xterm', () => {
  class MockTerminal {
    cols = 80;
    rows = 24;
    options: Record<string, unknown> = {};
    private textarea: HTMLTextAreaElement | null = null;
    private resizeListeners: Array<(size: { cols: number; rows: number }) => void> = [];
    get buffer() {
      return { active: mockBufferState };
    }
    loadAddon() {}
    open(el: HTMLElement) {
      const ta = document.createElement('textarea');
      ta.className = 'xterm-helper-textarea';
      el.appendChild(ta);
      this.textarea = ta;
    }
    onData() {
      return { dispose: () => {} };
    }
    onResize(cb: (size: { cols: number; rows: number }) => void) {
      this.resizeListeners.push(cb);
      return {
        dispose: () => {
          this.resizeListeners = this.resizeListeners.filter((l) => l !== cb);
        },
      };
    }
    resize(cols: number, rows: number) {
      this.cols = cols;
      this.rows = rows;
      for (const listener of this.resizeListeners) {
        listener({ cols, rows });
      }
    }
    write() {}
    focus() {
      focusMock();
      this.textarea?.focus();
    }
    scrollToBottom() {
      scrollToBottomMock();
    }
    scrollToLine(line: number) {
      scrollToLineMock(line);
    }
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
    proposeDimensions() {
      return proposedSize;
    }
    fit() {
      fitMock();
    }
  },
}));

vi.mock('@xterm/addon-webgl', () => ({
  WebglAddon: class {
    onContextLoss() {}
    dispose() {}
  },
}));

import { TerminalInstancePool } from './TerminalInstancePool';

function makeSizedContainer(width = 800, height = 400): HTMLDivElement {
  const container = document.createElement('div');
  Object.defineProperty(container, 'clientWidth', { configurable: true, value: width });
  Object.defineProperty(container, 'clientHeight', { configurable: true, value: height });
  document.body.appendChild(container);
  return container;
}

describe('TerminalInstancePool regressions', () => {
  afterEach(() => {
    pasteMock.mockReset();
    focusMock.mockReset();
    scrollToBottomMock.mockReset();
    scrollToLineMock.mockReset();
    fitMock.mockReset();
    proposedSize = { cols: 80, rows: 24 };
    mockBufferState = { viewportY: 120, baseY: 120 };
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
    const container = makeSizedContainer();
    pool.mount('sess-1', container, { onData: () => {}, onResize: () => {} });

    const textarea = container.querySelector<HTMLTextAreaElement>('.xterm-helper-textarea');
    expect(textarea).not.toBeNull();

    const xtermNativePasteListener = vi.fn();
    textarea!.addEventListener('paste', xtermNativePasteListener);

    const pastePromise = pool.pasteFromClipboard('sess-1');
    const duplicateNativePaste = new Event('paste', { bubbles: true, cancelable: true });
    textarea!.dispatchEvent(duplicateNativePaste);
    await pastePromise;

    expect(pasteMock).toHaveBeenCalledTimes(1);
    expect(pasteMock).toHaveBeenCalledWith('abcd');
    expect(duplicateNativePaste.defaultPrevented).toBe(true);
    expect(xtermNativePasteListener).not.toHaveBeenCalled();

    const independentNativePaste = new Event('paste', { bubbles: true, cancelable: true });
    textarea!.dispatchEvent(independentNativePaste);
    expect(independentNativePaste.defaultPrevented).toBe(false);
    expect(xtermNativePasteListener).toHaveBeenCalledTimes(1);

    expect(pool.copySelection('sess-1')).toBe(true);
    expect(writeText).toHaveBeenCalledWith('selected text');

    pool.destroy('sess-1');
    container.remove();
  });

  it('suppresses duplicate onResize when dimensions are unchanged across fit and remount', () => {
    const pool = new TerminalInstancePool();
    const container = makeSizedContainer();
    const onResize = vi.fn();

    pool.recordInitialSize('sess-resize', 80, 24);
    pool.mount('sess-resize', container, { onData: () => {}, onResize });
    pool.fit('sess-resize');
    pool.detach('sess-resize');
    pool.mount('sess-resize', container, { onData: () => {}, onResize });

    expect(onResize).not.toHaveBeenCalled();
    expect(fitMock).not.toHaveBeenCalled();

    // Actual size change triggers fit() and notifies onResize once
    proposedSize = { cols: 110, rows: 32 };
    const entry = pool.ensure('sess-resize');
    fitMock.mockImplementationOnce(() => {
      entry.terminal.resize(110, 32);
    });
    pool.fit('sess-resize');
    pool.fit('sess-resize');

    expect(onResize).toHaveBeenCalledTimes(1);
    expect(onResize).toHaveBeenCalledWith(110, 32);

    pool.destroy('sess-resize');
    container.remove();
  });

  it('preserves scroll position (bottom or explicit viewport line) across detach and remount', () => {
    const pool = new TerminalInstancePool();
    const container = makeSizedContainer();
    const rafSpy = vi
      .spyOn(window, 'requestAnimationFrame')
      .mockImplementation((cb: FrameRequestCallback) => {
        cb(0);
        return 1;
      });

    // Case 1: User was at bottom -> scrollToBottom restored
    mockBufferState = { viewportY: 200, baseY: 200 };
    pool.mount('sess-scroll', container, { onData: () => {}, onResize: () => {} });
    pool.detach('sess-scroll');
    pool.mount('sess-scroll', container, { onData: () => {}, onResize: () => {} });
    expect(scrollToBottomMock).toHaveBeenCalled();
    expect(scrollToLineMock).not.toHaveBeenCalled();

    scrollToBottomMock.mockReset();

    // Case 2: User scrolled up to line 42 -> scrollToLine(42) restored
    mockBufferState = { viewportY: 42, baseY: 200 };
    pool.detach('sess-scroll');
    pool.mount('sess-scroll', container, { onData: () => {}, onResize: () => {} });
    expect(scrollToLineMock).toHaveBeenCalledWith(42);
    expect(scrollToBottomMock).not.toHaveBeenCalled();

    rafSpy.mockRestore();
    pool.destroy('sess-scroll');
    container.remove();
  });

  it('keeps focus() idempotent when terminal textarea is already activeElement', () => {
    const pool = new TerminalInstancePool();
    const container = makeSizedContainer();
    pool.mount('sess-focus', container, { onData: () => {}, onResize: () => {} });

    pool.focus('sess-focus');
    pool.focus('sess-focus');
    expect(focusMock).toHaveBeenCalledTimes(1);

    pool.destroy('sess-focus');
    container.remove();
  });
});
