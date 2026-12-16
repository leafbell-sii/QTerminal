import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { FileEntry } from '@/contracts/generated';
import { deduplicateAncestorPaths, type TreeRow } from '@/domain/explorer';

interface UseExplorerSelectionParams {
  rootPath: string;
  rows: readonly TreeRow[];
}

export function useExplorerSelection({ rootPath, rows }: UseExplorerSelectionParams) {
  const [selectedPaths, setSelectedPaths] = useState<Set<string>>(() => new Set());
  const [checkedPaths, setCheckedPaths] = useState<Set<string>>(() => new Set());
  const [anchorIndex, setAnchorIndex] = useState(-1);
  const [focusedIndex, setFocusedIndex] = useState(-1);
  const focusedPathRef = useRef<string | null>(null);

  useEffect(() => {
    setSelectedPaths(new Set());
    setCheckedPaths(new Set());
    setAnchorIndex(-1);
    setFocusedIndex(-1);
    focusedPathRef.current = null;
  }, [rootPath]);

  // Auto-arm keyboard cursor on the first row when a directory loads,
  // and keep cursor aligned to the same entry across refreshes/expansions.
  useEffect(() => {
    if (rows.length === 0) {
      if (focusedIndex !== -1) setFocusedIndex(-1);
      focusedPathRef.current = null;
      return;
    }

    if (focusedPathRef.current) {
      const existingIdx = rows.findIndex((r) => r.entry.path === focusedPathRef.current);
      if (existingIdx >= 0) {
        if (existingIdx !== focusedIndex) {
          setFocusedIndex(existingIdx);
        }
        return;
      }
    }

    if (focusedIndex < 0 || focusedIndex >= rows.length) {
      const nextIdx = focusedIndex < 0 ? 0 : rows.length - 1;
      setFocusedIndex(nextIdx);
      focusedPathRef.current = rows[nextIdx]?.entry.path ?? null;
    } else {
      focusedPathRef.current = rows[focusedIndex]?.entry.path ?? null;
    }
  }, [focusedIndex, rows]);

  const entryByPath = useMemo(() => {
    const map = new Map<string, FileEntry>();
    for (const row of rows) {
      map.set(row.entry.path, row.entry);
    }
    return map;
  }, [rows]);

  const selectedEntries = useMemo(
    () => rows.filter((r) => selectedPaths.has(r.entry.path)).map((r) => r.entry),
    [rows, selectedPaths],
  );

  const checkedEntries = useMemo(() => {
    const list: FileEntry[] = [];
    for (const p of checkedPaths) {
      const found = entryByPath.get(p);
      if (found) list.push(found);
    }
    return list;
  }, [checkedPaths, entryByPath]);

  // Effective targets for batch actions (Del, Copy, Cut, Batch Bar):
  // If any checkboxes are checked, operate on deduplicated checked items;
  // otherwise fall back to row-selected entries.
  const effectiveActionEntries = useMemo(() => {
    const source = checkedEntries.length > 0 ? checkedEntries : selectedEntries;
    const deduped = new Set(deduplicateAncestorPaths(source.map((e) => e.path)));
    return source.filter((e) => deduped.has(e.path));
  }, [checkedEntries, selectedEntries]);

  const selectRange = useCallback(
    (from: number, to: number) => {
      const start = Math.min(from, to);
      const end = Math.max(from, to);
      const next = new Set<string>();
      for (let i = start; i <= end; i += 1) {
        const item = rows[i];
        if (item) next.add(item.entry.path);
      }
      setSelectedPaths(next);
    },
    [rows],
  );

  const handleRowSelect = useCallback(
    (index: number, entry: FileEntry, modifiers: { shiftKey: boolean; ctrlKey: boolean; metaKey: boolean }) => {
      setFocusedIndex(index);
      focusedPathRef.current = entry.path;
      if (modifiers.shiftKey && anchorIndex >= 0) {
        selectRange(anchorIndex, index);
      } else if (modifiers.ctrlKey || modifiers.metaKey) {
        setSelectedPaths((prev) => {
          const next = new Set(prev);
          if (next.has(entry.path)) next.delete(entry.path);
          else next.add(entry.path);
          return next;
        });
        setAnchorIndex(index);
      } else {
        setSelectedPaths(new Set([entry.path]));
        setAnchorIndex(index);
      }
    },
    [anchorIndex, selectRange],
  );

  const moveSelection = useCallback(
    (nextIdx: number, extendRange: boolean) => {
      if (rows.length === 0) return;
      const clamped = Math.max(0, Math.min(rows.length - 1, nextIdx));
      const row = rows[clamped];
      if (!row) return;
      setFocusedIndex(clamped);
      focusedPathRef.current = row.entry.path;
      if (extendRange && anchorIndex >= 0) {
        selectRange(anchorIndex, clamped);
      } else {
        setAnchorIndex(clamped);
        setSelectedPaths(new Set([row.entry.path]));
      }
    },
    [anchorIndex, rows, selectRange],
  );

  const toggleCheck = useCallback((path: string) => {
    setCheckedPaths((prev) => {
      const next = new Set(prev);
      if (next.has(path)) next.delete(path);
      else next.add(path);
      return next;
    });
  }, []);

  const toggleCheckAllVisible = useCallback(() => {
    setCheckedPaths((prev) => {
      const allVisibleChecked =
        rows.length > 0 && rows.every((r) => prev.has(r.entry.path));
      if (allVisibleChecked) {
        const next = new Set(prev);
        for (const r of rows) next.delete(r.entry.path);
        return next;
      }
      const next = new Set(prev);
      for (const r of rows) next.add(r.entry.path);
      return next;
    });
  }, [rows]);

  const clearChecks = useCallback(() => {
    setCheckedPaths(new Set());
  }, []);

  const removePathsFromChecks = useCallback((pathsToRemove: readonly string[]) => {
    if (pathsToRemove.length === 0) return;
    const removeSet = new Set(pathsToRemove.map((p) => p.toLowerCase()));
    setCheckedPaths((prev) => {
      if (prev.size === 0) return prev;
      const next = new Set<string>();
      for (const p of prev) {
        if (!removeSet.has(p.toLowerCase())) {
          next.add(p);
        }
      }
      return next;
    });
  }, []);

  const allVisibleChecked =
    rows.length > 0 && rows.every((r) => checkedPaths.has(r.entry.path));
  const someVisibleChecked =
    !allVisibleChecked && rows.some((r) => checkedPaths.has(r.entry.path));

  return {
    selectedPaths,
    setSelectedPaths,
    checkedPaths,
    focusedIndex,
    setFocusedIndex,
    selectedEntries,
    checkedEntries,
    effectiveActionEntries,
    allVisibleChecked,
    someVisibleChecked,
    handleRowSelect,
    moveSelection,
    toggleCheck,
    toggleCheckAllVisible,
    clearChecks,
    removePathsFromChecks,
  };
}
