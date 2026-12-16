import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { commandBus } from '@/domain/commands';
import { DEFAULT_KEYBINDINGS } from '@/domain/shortcuts';
import { useLayoutStore } from '@/stores/layoutStore';
import { useUiStore } from '@/stores/uiStore';
import { attachKeybindingRouter, deriveActiveContexts } from './keybindingRouter';

describe('keybindingRouter terminal context & Ctrl+Shift+V regression', () => {
  let cleanupRouter: (() => void) | null = null;
  let host: HTMLDivElement;
  let xtermTextarea: HTMLTextAreaElement;

  beforeEach(() => {
    useUiStore.setState({ activeModal: null });
    const state = useLayoutStore.getState();
    const focusedPaneId = state.focusedPaneId;
    const focusedPane = state.panes[focusedPaneId];
    const activeTab = focusedPane?.tabs.find((t) => t.id === focusedPane.activeTabId);
    if (activeTab && activeTab.activeView !== 'terminal') {
      state.togglePaneMode(focusedPaneId);
    }

    host = document.createElement('div');
    host.className = 'qt-xterm-host';
    xtermTextarea = document.createElement('textarea');
    xtermTextarea.className = 'xterm-helper-textarea';
    host.appendChild(xtermTextarea);
    document.body.appendChild(host);
  });

  afterEach(() => {
    cleanupRouter?.();
    cleanupRouter = null;
    host.remove();
  });

  it('treats xterm-helper-textarea as terminal context instead of input context', () => {
    const xtermContexts = deriveActiveContexts(xtermTextarea);
    expect(xtermContexts.has('terminal')).toBe(true);
    expect(xtermContexts.has('input')).toBe(false);

    const regularInput = document.createElement('input');
    const inputContexts = deriveActiveContexts(regularInput);
    expect(inputContexts.has('input')).toBe(true);
    expect(inputContexts.has('terminal')).toBe(false);

    const checkboxInput = document.createElement('input');
    checkboxInput.type = 'checkbox';
    const checkboxContexts = deriveActiveContexts(checkboxInput);
    expect(checkboxContexts.has('input')).toBe(false);
    expect(checkboxContexts.has('terminal')).toBe(true);
  });

  it('prevents default and dispatches terminal.paste exactly once on Ctrl+Shift+V (ignoring repeat)', () => {
    const pasteSpy = vi.fn();
    const unsub = commandBus.register('terminal.paste', pasteSpy);
    cleanupRouter = attachKeybindingRouter(DEFAULT_KEYBINDINGS);

    const keyDown = new KeyboardEvent('keydown', {
      code: 'KeyV',
      key: 'V',
      ctrlKey: true,
      shiftKey: true,
      bubbles: true,
      cancelable: true,
    });
    xtermTextarea.dispatchEvent(keyDown);

    expect(keyDown.defaultPrevented).toBe(true);
    expect(pasteSpy).toHaveBeenCalledTimes(1);

    // Held auto-repeat should also prevent default without duplicating paste.
    const repeatDown = new KeyboardEvent('keydown', {
      code: 'KeyV',
      key: 'V',
      ctrlKey: true,
      shiftKey: true,
      repeat: true,
      bubbles: true,
      cancelable: true,
    });
    xtermTextarea.dispatchEvent(repeatDown);
    expect(repeatDown.defaultPrevented).toBe(true);
    expect(pasteSpy).toHaveBeenCalledTimes(1);

    // Plain Ctrl+C and Ctrl+W must pass straight through to the shell.
    const ctrlC = new KeyboardEvent('keydown', {
      code: 'KeyC',
      key: 'c',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    xtermTextarea.dispatchEvent(ctrlC);
    expect(ctrlC.defaultPrevented).toBe(false);

    const ctrlW = new KeyboardEvent('keydown', {
      code: 'KeyW',
      key: 'w',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    xtermTextarea.dispatchEvent(ctrlW);
    expect(ctrlW.defaultPrevented).toBe(false);

    // Alt+Arrow and Ctrl+T must work globally even when terminal is focused.
    const focusDirSpy = vi.fn();
    const tabNewSpy = vi.fn();
    const unsubDir = commandBus.register('pane.focusDirection', focusDirSpy);
    const unsubTab = commandBus.register('tab.new', tabNewSpy);

    const altRight = new KeyboardEvent('keydown', {
      code: 'ArrowRight',
      key: 'ArrowRight',
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    xtermTextarea.dispatchEvent(altRight);
    expect(altRight.defaultPrevented).toBe(true);
    expect(focusDirSpy).toHaveBeenCalledWith({ direction: 'right' });

    const ctrlT = new KeyboardEvent('keydown', {
      code: 'KeyT',
      key: 't',
      ctrlKey: true,
      bubbles: true,
      cancelable: true,
    });
    xtermTextarea.dispatchEvent(ctrlT);
    expect(ctrlT.defaultPrevented).toBe(true);
    expect(tabNewSpy).toHaveBeenCalledTimes(1);

    unsubDir();
    unsubTab();
    unsub();
  });

  it('dispatches explorer.openFilter on Ctrl+Alt+F only in explorer context', () => {
    const filterSpy = vi.fn();
    const unsub = commandBus.register('explorer.openFilter', filterSpy);
    cleanupRouter = attachKeybindingRouter(DEFAULT_KEYBINDINGS);

    // Currently in terminal context -> must NOT intercept Ctrl+Alt+F
    const inTerm = new KeyboardEvent('keydown', {
      code: 'KeyF',
      key: 'f',
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    xtermTextarea.dispatchEvent(inTerm);
    expect(inTerm.defaultPrevented).toBe(false);
    expect(filterSpy).not.toHaveBeenCalled();

    // Switch focused pane back to explorer context -> must dispatch explorer.openFilter
    const state = useLayoutStore.getState();
    state.togglePaneMode(state.focusedPaneId);
    const explorerDiv = document.createElement('div');
    document.body.appendChild(explorerDiv);
    const inExplorer = new KeyboardEvent('keydown', {
      code: 'KeyF',
      key: 'f',
      ctrlKey: true,
      altKey: true,
      bubbles: true,
      cancelable: true,
    });
    explorerDiv.dispatchEvent(inExplorer);
    expect(inExplorer.defaultPrevented).toBe(true);
    expect(filterSpy).toHaveBeenCalledTimes(1);

    explorerDiv.remove();
    unsub();
  });
});
