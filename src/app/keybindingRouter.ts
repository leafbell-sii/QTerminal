import { commandBus, type CommandId } from '@/domain/commands';
import {
  DEFAULT_KEYBINDINGS,
  resolveKeybinding,
  type KeybindingEntry,
  type ShortcutContext,
} from '@/domain/shortcuts';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';
import { useUiStore } from '@/stores/uiStore';

function isXtermHelperTextarea(target: HTMLElement): boolean {
  return (
    target.classList.contains('xterm-helper-textarea') ||
    Boolean(target.closest('.qt-xterm-host'))
  );
}

const NON_TEXT_INPUT_TYPES = new Set([
  'checkbox',
  'radio',
  'button',
  'submit',
  'reset',
  'range',
  'color',
  'file',
  'image',
]);

function isEditableElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) {
    return false;
  }
  if (isXtermHelperTextarea(target)) {
    return false;
  }
  const tagName = target.tagName;
  if (tagName === 'INPUT') {
    const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if (tagName === 'TEXTAREA' || tagName === 'SELECT') {
    return true;
  }
  return target.isContentEditable;
}

export function deriveActiveContexts(target: EventTarget | null): Set<ShortcutContext> {
  const contexts = new Set<ShortcutContext>(['global']);
  const ui = useUiStore.getState();

  if (ui.activeModal !== null) {
    contexts.add('modal');
    return contexts;
  }

  if (isEditableElement(target)) {
    contexts.add('input');
    return contexts;
  }

  if (target instanceof HTMLElement && target.closest('.qt-viewer')) {
    return contexts;
  }

  const layout = useLayoutStore.getState();
  const focusedPane = layout.panes[layout.focusedPaneId];
  const activeTab = getActiveTab(focusedPane);

  if (activeTab?.activeView === 'terminal') {
    contexts.add('terminal');
  } else {
    contexts.add('explorer');
  }

  return contexts;
}

/**
 * Installs a window-level capture keydown listener that routes physical ScanCode
 * shortcuts through the pure domain matcher into CommandBus.
 */
export function attachKeybindingRouter(
  bindings: readonly KeybindingEntry[] = DEFAULT_KEYBINDINGS,
): () => void {
  const handleKeyDown = (event: KeyboardEvent) => {
    const activeContexts = deriveActiveContexts(event.target);
    const result = resolveKeybinding(
      {
        code: event.code,
        key: event.key,
        ctrlKey: event.ctrlKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        metaKey: event.metaKey,
        isComposing: event.isComposing,
        keyCode: event.keyCode,
      },
      activeContexts,
      bindings,
    );

    if (!result.matched) {
      return;
    }

    event.preventDefault();
    event.stopPropagation();

    const { commandId, payload } = result.binding;
    if (event.repeat && (commandId === 'terminal.paste' || commandId === 'terminal.copy')) {
      return;
    }
    if (payload === undefined) {
      commandBus.dispatch(commandId as CommandId, undefined as never);
    } else {
      commandBus.dispatch(commandId as CommandId, payload as never);
    }
  };

  window.addEventListener('keydown', handleKeyDown, { capture: true });
  return () => {
    window.removeEventListener('keydown', handleKeyDown, { capture: true });
  };
}
