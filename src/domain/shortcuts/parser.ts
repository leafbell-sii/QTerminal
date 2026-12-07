import type { KeyEventLike, NormalizedShortcut } from './types';

const MODIFIER_ONLY_CODES = new Set([
  'ControlLeft',
  'ControlRight',
  'ShiftLeft',
  'ShiftRight',
  'AltLeft',
  'AltRight',
  'MetaLeft',
  'MetaRight',
]);

const KOREAN_IME_CODES = new Set(['Lang1', 'Lang2', 'KanaMode', 'Convert', 'NonConvert']);

/**
 * Shell control signals & keys that MUST pass through to xterm.js/PTY when terminal is focused.
 * See docs/spec/04-ui-layouts-presets-shortcuts.md §4.3.
 */
export const TERMINAL_RESERVED_SIGNALS: ReadonlySet<string> = new Set([
  'Control+KeyC',
  'Control+KeyD',
  'Control+KeyL',
  'Control+KeyR',
  'Control+KeyW',
  'Control+KeyT',
  'Control+KeyB',
  'Control+KeyS',
  'Control+KeyZ',
  'Control+KeyA',
  'Control+KeyE',
  'Control+KeyU',
  'Control+KeyK',
  'Alt+ArrowUp',
  'Alt+ArrowDown',
  'Alt+ArrowLeft',
  'Alt+ArrowRight',
  'Tab',
  'Escape',
  'F1',
  'F2',
  'F3',
  'F4',
  'F5',
  'F6',
  'F7',
  'F8',
  'F9',
  'F10',
  'F11',
  'F12',
]);

export function formatCanonicalShortcut(parts: {
  ctrl: boolean;
  alt: boolean;
  shift: boolean;
  meta: boolean;
  code: string;
}): string {
  const tokens: string[] = [];
  if (parts.ctrl) tokens.push('Control');
  if (parts.alt) tokens.push('Alt');
  if (parts.shift) tokens.push('Shift');
  if (parts.meta) tokens.push('Meta');
  tokens.push(parts.code);
  return tokens.join('+');
}

export function parseShortcut(shortcut: string): NormalizedShortcut | null {
  const rawTokens = shortcut
    .split('+')
    .map((token) => token.trim())
    .filter(Boolean);

  if (rawTokens.length === 0) {
    return null;
  }

  let ctrl = false;
  let alt = false;
  let shift = false;
  let meta = false;
  let code = '';

  for (const token of rawTokens) {
    const lower = token.toLowerCase();
    if (lower === 'ctrl' || lower === 'control') {
      ctrl = true;
    } else if (lower === 'alt') {
      alt = true;
    } else if (lower === 'shift') {
      shift = true;
    } else if (lower === 'meta' || lower === 'win' || lower === 'cmd') {
      meta = true;
    } else {
      if (code !== '') {
        return null;
      }
      code = token;
    }
  }

  if (code === '' || MODIFIER_ONLY_CODES.has(code)) {
    return null;
  }

  return {
    ctrl,
    alt,
    shift,
    meta,
    code,
    canonical: formatCanonicalShortcut({ ctrl, alt, shift, meta, code }),
  };
}

export function isModifierOnlyCode(code: string): boolean {
  return MODIFIER_ONLY_CODES.has(code);
}

/**
 * Protects Korean 103/106 keyboard Hangul/Hanja keys and active IME composition events.
 */
export function isImeProtectedEvent(event: KeyEventLike): boolean {
  if (KOREAN_IME_CODES.has(event.code)) {
    return true;
  }
  const hasCommandModifier = event.ctrlKey || event.altKey || event.metaKey;
  if (!hasCommandModifier && (event.isComposing === true || event.keyCode === 229)) {
    return true;
  }
  return false;
}

export function normalizeKeyEvent(event: KeyEventLike): NormalizedShortcut | null {
  if (!event.code || isModifierOnlyCode(event.code)) {
    return null;
  }
  return {
    ctrl: event.ctrlKey,
    alt: event.altKey,
    shift: event.shiftKey,
    meta: event.metaKey,
    code: event.code,
    canonical: formatCanonicalShortcut({
      ctrl: event.ctrlKey,
      alt: event.altKey,
      shift: event.shiftKey,
      meta: event.metaKey,
      code: event.code,
    }),
  };
}

export function isTerminalReservedSignal(canonicalShortcut: string): boolean {
  return TERMINAL_RESERVED_SIGNALS.has(canonicalShortcut);
}
