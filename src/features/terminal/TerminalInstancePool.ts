import { FitAddon } from '@xterm/addon-fit';
import { WebglAddon } from '@xterm/addon-webgl';
import { Terminal, type IDisposable, type ITheme } from '@xterm/xterm';
import { DEFAULT_MAX_WEBGL_CONTEXTS, WebglBudgetManager } from '@/domain/terminal';

export interface TerminalMountCallbacks {
  onData: (data: string) => void;
  onResize: (cols: number, rows: number) => void;
}

interface PooledTerminalEntry {
  sessionId: string;
  terminal: Terminal;
  fitAddon: FitAddon;
  hostEl: HTMLDivElement;
  opened: boolean;
  mountedContainer: HTMLElement | null;
  webglAddon: WebglAddon | null;
  dataDisposable: IDisposable | null;
  resizeDisposable: IDisposable | null;
  onResizeCallback: ((cols: number, rows: number) => void) | null;
  lastSentSize: { cols: number; rows: number } | null;
  savedScroll: { wasAtBottom: boolean; viewportY: number } | null;
  pendingChunks: Uint8Array[];
  suppressNativePasteUntil: number;
  removePasteGuard: () => void;
}

const DARK_THEME: ITheme = {
  background: '#111318',
  foreground: '#e5e7eb',
  cursor: '#60a5fa',
  cursorAccent: '#111318',
  selectionBackground: 'rgba(96, 165, 250, 0.35)',
  black: '#1f2937',
  red: '#f87171',
  green: '#4ade80',
  yellow: '#facc15',
  blue: '#60a5fa',
  magenta: '#c084fc',
  cyan: '#22d3ee',
  white: '#e5e7eb',
  brightBlack: '#6b7280',
  brightRed: '#fca5a5',
  brightGreen: '#86efac',
  brightYellow: '#fde047',
  brightBlue: '#93c5fd',
  brightMagenta: '#d8b4fe',
  brightCyan: '#67e8f9',
  brightWhite: '#f9fafb',
};

const LIGHT_THEME: ITheme = {
  background: '#fafafa',
  foreground: '#18181b',
  cursor: '#2563eb',
  cursorAccent: '#fafafa',
  selectionBackground: 'rgba(37, 99, 235, 0.22)',
  black: '#18181b',
  red: '#dc2626',
  green: '#16a34a',
  yellow: '#ca8a04',
  blue: '#2563eb',
  magenta: '#9333ea',
  cyan: '#0891b2',
  white: '#e4e4e7',
  brightBlack: '#71717a',
  brightRed: '#ef4444',
  brightGreen: '#22c55e',
  brightYellow: '#eab308',
  brightBlue: '#3b82f6',
  brightMagenta: '#a855f7',
  brightCyan: '#06b6d4',
  brightWhite: '#ffffff',
};

const DEFAULT_SCROLLBACK = 5000;
const NATIVE_PASTE_GUARD_MS = 150;

/**
 * Owns xterm.js Terminal instances and their host DOM elements independently of
 * React component mount/unmount cycles (Spec 01 §4 & Spec 03 §2.2).
 *
 * Switching explorer <-> terminal simply attaches/detaches the pre-existing DOM
 * node (sub-50ms) and acquires/disposes the WebGL addon under a strict 4-context
 * budget so background/hidden terminals never hold GPU resources.
 */
export class TerminalInstancePool {
  private readonly entries = new Map<string, PooledTerminalEntry>();
  private readonly webglBudget: WebglBudgetManager;
  private currentTheme: 'dark' | 'light' = 'dark';
  private webglDisabledForEnv = false;

  constructor(maxWebglContexts = DEFAULT_MAX_WEBGL_CONTEXTS) {
    this.webglBudget = new WebglBudgetManager(maxWebglContexts);
  }

  ensure(sessionId: string): PooledTerminalEntry {
    const existing = this.entries.get(sessionId);
    if (existing) {
      return existing;
    }

    const terminal = new Terminal({
      scrollback: DEFAULT_SCROLLBACK,
      fontFamily: 'Cascadia Mono, D2Coding, Consolas, monospace',
      fontSize: 13,
      lineHeight: 1.2,
      cursorBlink: true,
      cursorStyle: 'block',
      convertEol: false,
      theme: this.currentTheme === 'dark' ? DARK_THEME : LIGHT_THEME,
      allowProposedApi: false,
    });

    const fitAddon = new FitAddon();
    terminal.loadAddon(fitAddon);

    const hostEl = document.createElement('div');
    hostEl.className = 'qt-xterm-host';

    const entry: PooledTerminalEntry = {
      sessionId,
      terminal,
      fitAddon,
      hostEl,
      opened: false,
      mountedContainer: null,
      webglAddon: null,
      dataDisposable: null,
      resizeDisposable: null,
      onResizeCallback: null,
      lastSentSize: null,
      savedScroll: null,
      pendingChunks: [],
      suppressNativePasteUntil: 0,
      removePasteGuard: () => {},
    };

    const handleHostPasteCapture = (event: ClipboardEvent) => {
      if (performance.now() < entry.suppressNativePasteUntil) {
        entry.suppressNativePasteUntil = 0;
        event.preventDefault();
        event.stopImmediatePropagation();
      }
    };
    hostEl.addEventListener('paste', handleHostPasteCapture, { capture: true });
    entry.removePasteGuard = () => {
      hostEl.removeEventListener('paste', handleHostPasteCapture, { capture: true });
    };

    this.entries.set(sessionId, entry);
    return entry;
  }

  /** Records the initial PTY dimensions used at spawn so identical sizes are not re-sent. */
  recordInitialSize(sessionId: string, cols: number, rows: number): void {
    const entry = this.ensure(sessionId);
    if (cols > 0 && rows > 0 && entry.lastSentSize === null) {
      entry.lastSentSize = { cols, rows };
    }
  }

  mount(sessionId: string, container: HTMLElement, callbacks: TerminalMountCallbacks): void {
    const entry = this.ensure(sessionId);

    // Rebind callbacks
    entry.dataDisposable?.dispose();
    entry.resizeDisposable?.dispose();
    entry.onResizeCallback = callbacks.onResize;
    entry.dataDisposable = entry.terminal.onData(callbacks.onData);
    entry.resizeDisposable = entry.terminal.onResize(({ cols, rows }) => {
      this.emitResizeIfChanged(entry, cols, rows);
    });

    if (entry.mountedContainer !== container) {
      container.replaceChildren(entry.hostEl);
      entry.mountedContainer = container;
    }

    if (!entry.opened) {
      entry.terminal.open(entry.hostEl);
      entry.opened = true;
      if (entry.pendingChunks.length > 0) {
        for (const chunk of entry.pendingChunks) {
          entry.terminal.write(chunk);
        }
        entry.pendingChunks = [];
      }
    }

    this.tryAttachWebgl(entry);
    this.fit(sessionId);

    if (entry.savedScroll) {
      const snapshot = entry.savedScroll;
      entry.savedScroll = null;
      const restoreScroll = () => {
        if (!entry.opened || !entry.mountedContainer) return;
        if (snapshot.wasAtBottom) {
          entry.terminal.scrollToBottom();
        } else {
          entry.terminal.scrollToLine(snapshot.viewportY);
        }
      };
      restoreScroll();
      if (typeof requestAnimationFrame === 'function') {
        requestAnimationFrame(restoreScroll);
      }
    }
  }

  detach(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;

    if (entry.opened) {
      const activeBuf = entry.terminal.buffer?.active;
      if (activeBuf) {
        entry.savedScroll = {
          wasAtBottom: activeBuf.viewportY >= activeBuf.baseY,
          viewportY: activeBuf.viewportY,
        };
      }
    }

    this.disposeWebgl(entry);

    entry.dataDisposable?.dispose();
    entry.dataDisposable = null;
    entry.resizeDisposable?.dispose();
    entry.resizeDisposable = null;
    entry.onResizeCallback = null;

    if (entry.hostEl.parentElement) {
      entry.hostEl.parentElement.removeChild(entry.hostEl);
    }
    entry.mountedContainer = null;
  }

  destroy(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry) return;

    this.detach(sessionId);
    entry.removePasteGuard();
    entry.terminal.dispose();
    this.entries.delete(sessionId);
  }

  writeOutput(sessionId: string, bytes: Uint8Array): void {
    if (bytes.length === 0) return;
    const entry = this.ensure(sessionId);
    if (entry.opened) {
      entry.terminal.write(bytes);
    } else {
      entry.pendingChunks.push(bytes);
    }
  }

  fit(sessionId: string): { cols: number; rows: number } | null {
    const entry = this.entries.get(sessionId);
    if (!entry || !entry.opened || !entry.mountedContainer) {
      return null;
    }
    if (entry.mountedContainer.clientWidth === 0 || entry.mountedContainer.clientHeight === 0) {
      return null;
    }
    try {
      const proposed =
        typeof entry.fitAddon.proposeDimensions === 'function'
          ? entry.fitAddon.proposeDimensions()
          : undefined;
      if (
        !proposed ||
        proposed.cols !== entry.terminal.cols ||
        proposed.rows !== entry.terminal.rows
      ) {
        entry.fitAddon.fit();
      }
      const cols = entry.terminal.cols;
      const rows = entry.terminal.rows;
      this.emitResizeIfChanged(entry, cols, rows);
      return { cols, rows };
    } catch {
      return null;
    }
  }

  focus(sessionId: string): void {
    const entry = this.entries.get(sessionId);
    if (!entry || !entry.opened) {
      return;
    }
    const active = document.activeElement;
    if (active instanceof HTMLElement && entry.hostEl.contains(active)) {
      return;
    }
    entry.terminal.focus();
  }

  copySelection(sessionId: string): boolean {
    const entry = this.entries.get(sessionId);
    if (!entry || !entry.opened) {
      return false;
    }
    const selection = entry.terminal.getSelection();
    if (!selection) {
      return false;
    }
    void navigator.clipboard?.writeText(selection).catch(() => {});
    return true;
  }

  async pasteFromClipboard(sessionId: string): Promise<void> {
    const entry = this.entries.get(sessionId);
    if (!entry || !entry.opened) {
      return;
    }
    entry.suppressNativePasteUntil = performance.now() + NATIVE_PASTE_GUARD_MS;
    try {
      const text = await navigator.clipboard?.readText();
      if (text) {
        entry.terminal.paste(text);
      }
    } catch {
      // Ignore clipboard read errors when clipboard is empty or unavailable.
    }
  }

  setTheme(theme: 'dark' | 'light'): void {
    this.currentTheme = theme;
    const palette = theme === 'dark' ? DARK_THEME : LIGHT_THEME;
    for (const entry of this.entries.values()) {
      entry.terminal.options.theme = palette;
    }
  }

  has(sessionId: string): boolean {
    return this.entries.has(sessionId);
  }

  activeWebglCount(): number {
    return this.webglBudget.activeCount();
  }

  private emitResizeIfChanged(entry: PooledTerminalEntry, cols: number, rows: number): void {
    if (cols <= 0 || rows <= 0) {
      return;
    }
    if (
      entry.lastSentSize &&
      entry.lastSentSize.cols === cols &&
      entry.lastSentSize.rows === rows
    ) {
      return;
    }
    entry.lastSentSize = { cols, rows };
    entry.onResizeCallback?.(cols, rows);
  }

  private tryAttachWebgl(entry: PooledTerminalEntry): void {
    if (this.webglDisabledForEnv || entry.webglAddon || !entry.opened) {
      return;
    }
    if (!this.webglBudget.acquire(entry.sessionId)) {
      return;
    }

    try {
      const addon = new WebglAddon();
      addon.onContextLoss(() => {
        this.disposeWebgl(entry);
      });
      entry.terminal.loadAddon(addon);
      entry.webglAddon = addon;
    } catch {
      this.webglBudget.release(entry.sessionId);
      // Gracefully fall back to xterm default DOM/Canvas renderer (e.g. jsdom / headless GPU).
      this.webglDisabledForEnv = true;
    }
  }

  private disposeWebgl(entry: PooledTerminalEntry): void {
    if (entry.webglAddon) {
      try {
        entry.webglAddon.dispose();
      } catch {
        // Ignore disposal errors when WebGL context is already lost.
      }
      entry.webglAddon = null;
    }
    this.webglBudget.release(entry.sessionId);
  }
}

export const terminalPool = new TerminalInstancePool();
