import { useCallback, type KeyboardEvent, type RefObject } from 'react';
import type { FileEntry } from '@/contracts/generated';
import { moveGridIndex, type GridNavKey, type TreeRow } from '@/domain/explorer';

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

export function isEditableOrDialogTarget(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  const tag = target.tagName;
  if (tag === 'INPUT') {
    const inputType = ((target as HTMLInputElement).type || 'text').toLowerCase();
    return !NON_TEXT_INPUT_TYPES.has(inputType);
  }
  if (tag === 'TEXTAREA' || tag === 'SELECT' || target.isContentEditable) {
    return true;
  }
  return Boolean(target.closest('[role="dialog"], .qt-explorer-modal-backdrop'));
}

export interface UseExplorerKeyboardParams {
  disabled: boolean;
  gridColumns?: number;
  filterOpen: boolean;
  filterInputRef: RefObject<HTMLInputElement | null>;
  visibleRows: readonly TreeRow[];
  focusedIndex: number;
  selectedEntries: readonly FileEntry[];
  effectiveActionCount: number;
  parentPath: string | null;
  onMoveSelection: (nextIdx: number, extendRange: boolean) => void;
  onSelectAll: () => void;
  onExpandFolder: (path: string) => void;
  onCollapseFolder: (path: string) => void;
  onOpenEntry: (entry: FileEntry) => void;
  onOpenInlineEditor: (entry: FileEntry) => void;
  onTogglePinFocused?: () => void;
  onNavigateParent: (parentPath: string) => void;
  onStartEditAddress: () => void;
  onStartRename: (path: string) => void;
  onCopy: () => void;
  onCut: () => void;
  onPaste: () => void;
  onDelete: (permanent: boolean) => void;
  onRefresh: () => void;
  onCloseFilter: () => void;
}

export function useExplorerKeyboard({
  disabled,
  gridColumns = 0,
  filterOpen,
  filterInputRef,
  visibleRows,
  focusedIndex,
  selectedEntries,
  effectiveActionCount,
  parentPath,
  onMoveSelection,
  onSelectAll,
  onExpandFolder,
  onCollapseFolder,
  onOpenEntry,
  onOpenInlineEditor,
  onTogglePinFocused,
  onNavigateParent,
  onStartEditAddress,
  onStartRename,
  onCopy,
  onCut,
  onPaste,
  onDelete,
  onRefresh,
  onCloseFilter,
}: UseExplorerKeyboardParams) {
  return useCallback(
    (e: KeyboardEvent<HTMLDivElement>) => {
      if (disabled || e.nativeEvent.isComposing || e.keyCode === 229) {
        return;
      }
      if (
        document.activeElement === filterInputRef.current ||
        isEditableOrDialogTarget(e.target) ||
        isEditableOrDialogTarget(document.activeElement)
      ) {
        return;
      }

      if (e.ctrlKey && !e.altKey && !e.shiftKey && !e.metaKey) {
        if (e.code === 'KeyL') {
          e.preventDefault();
          onStartEditAddress();
          return;
        }
        if (e.code === 'KeyA') {
          e.preventDefault();
          onSelectAll();
          return;
        }
        if (e.code === 'KeyC') {
          e.preventDefault();
          onCopy();
          return;
        }
        if (e.code === 'KeyX') {
          e.preventDefault();
          onCut();
          return;
        }
        if (e.code === 'KeyV') {
          e.preventDefault();
          onPaste();
          return;
        }
      }

      const focusedRow =
        focusedIndex >= 0 && focusedIndex < visibleRows.length
          ? visibleRows[focusedIndex]
          : undefined;

      const isEnter = e.code === 'Enter' || e.code === 'NumpadEnter' || e.key === 'Enter';

      // Alt + Enter: open focused/selected file directly in the built-in editor.
      if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && isEnter) {
        const target =
          focusedRow?.entry ?? (selectedEntries.length === 1 ? selectedEntries[0] : undefined);
        if (target && target.kind !== 'directory') {
          e.preventDefault();
          e.stopPropagation();
          onOpenInlineEditor(target);
        }
        return;
      }

      // Alt + P: toggle in-directory priority pin for focused/selected item(s).
      if (e.altKey && !e.ctrlKey && !e.shiftKey && !e.metaKey && e.code === 'KeyP') {
        if (onTogglePinFocused && (focusedRow || selectedEntries.length > 0)) {
          e.preventDefault();
          e.stopPropagation();
          onTogglePinFocused();
        }
        return;
      }

      // Ignore any other Ctrl/Alt/Meta combos so global shortcuts (e.g. Alt+Arrows) pass cleanly.
      if (e.ctrlKey || e.altKey || e.metaKey) {
        return;
      }

      if (
        gridColumns > 0 &&
        (e.key === 'ArrowDown' ||
          e.key === 'ArrowUp' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight' ||
          e.key === 'Home' ||
          e.key === 'End' ||
          e.key === 'PageDown' ||
          e.key === 'PageUp')
      ) {
        e.preventDefault();
        const nextIdx = moveGridIndex(
          focusedIndex,
          e.key as GridNavKey,
          visibleRows.length,
          gridColumns,
        );
        if (nextIdx >= 0) {
          onMoveSelection(nextIdx, e.shiftKey);
        }
      } else if (e.key === 'ArrowDown') {
        e.preventDefault();
        onMoveSelection(focusedIndex < 0 ? 0 : focusedIndex + 1, e.shiftKey);
      } else if (e.key === 'ArrowUp') {
        e.preventDefault();
        onMoveSelection(focusedIndex <= 0 ? 0 : focusedIndex - 1, e.shiftKey);
      } else if (e.key === 'ArrowRight' && !e.shiftKey) {
        e.preventDefault();
        if (!focusedRow && visibleRows.length > 0) {
          onMoveSelection(0, false);
          return;
        }
        if (focusedRow && focusedRow.entry.kind === 'directory') {
          if (!focusedRow.isExpanded) {
            onExpandFolder(focusedRow.entry.path);
          } else if (focusedIndex + 1 < visibleRows.length) {
            onMoveSelection(focusedIndex + 1, false);
          }
        }
      } else if (e.key === 'ArrowLeft' && !e.shiftKey) {
        e.preventDefault();
        if (!focusedRow) return;
        if (focusedRow.entry.kind === 'directory' && focusedRow.isExpanded) {
          onCollapseFolder(focusedRow.entry.path);
        } else if (focusedRow.depth > 0) {
          const parentIdx = visibleRows.findIndex((r) => r.entry.path === focusedRow.parentPath);
          if (parentIdx >= 0) onMoveSelection(parentIdx, false);
        }
      } else if (e.key === 'Home') {
        e.preventDefault();
        onMoveSelection(0, e.shiftKey);
      } else if (e.key === 'End') {
        e.preventDefault();
        onMoveSelection(visibleRows.length - 1, e.shiftKey);
      } else if (e.key === 'PageDown') {
        e.preventDefault();
        onMoveSelection((focusedIndex < 0 ? 0 : focusedIndex) + 15, e.shiftKey);
      } else if (e.key === 'PageUp') {
        e.preventDefault();
        onMoveSelection((focusedIndex < 0 ? 0 : focusedIndex) - 15, e.shiftKey);
      } else if (isEnter && !e.shiftKey) {
        const target =
          selectedEntries.length === 1 ? selectedEntries[0] : focusedRow?.entry;
        if (target) {
          e.preventDefault();
          onOpenEntry(target);
        }
      } else if (e.key === 'Backspace' && !e.shiftKey && parentPath) {
        e.preventDefault();
        onNavigateParent(parentPath);
      } else if (e.key === 'F2' && !e.shiftKey) {
        const target =
          selectedEntries.length === 1 ? selectedEntries[0] : focusedRow?.entry;
        if (target) {
          e.preventDefault();
          onStartRename(target.path);
        }
      } else if (e.key === 'Delete' && effectiveActionCount > 0) {
        e.preventDefault();
        onDelete(e.shiftKey);
      } else if (e.key === 'F5' && !e.shiftKey) {
        e.preventDefault();
        onRefresh();
      } else if (e.key === 'Escape' && filterOpen) {
        e.preventDefault();
        onCloseFilter();
      }
    },
    [
      disabled,
      effectiveActionCount,
      filterInputRef,
      filterOpen,
      focusedIndex,
      gridColumns,
      onCloseFilter,
      onCollapseFolder,
      onCopy,
      onCut,
      onDelete,
      onExpandFolder,
      onMoveSelection,
      onNavigateParent,
      onOpenEntry,
      onOpenInlineEditor,
      onTogglePinFocused,
      onPaste,
      onRefresh,
      onSelectAll,
      onStartEditAddress,
      onStartRename,
      parentPath,
      selectedEntries,
      visibleRows,
    ],
  );
}
