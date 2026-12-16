import { useCallback, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { findTextMatches, stepMatchIndex } from '@/domain/explorer';

interface UseViewerSearchParams {
  content: string;
  isTextKind: boolean;
  isMarkdownPreview: boolean;
  entryPath: string;
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  gutterRef: RefObject<HTMLDivElement | null>;
  viewerRef: RefObject<HTMLDivElement | null>;
}

export function useViewerSearch({
  content,
  isTextKind,
  isMarkdownPreview,
  entryPath,
  textareaRef,
  gutterRef,
  viewerRef,
}: UseViewerSearchParams) {
  const [findOpen, setFindOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [debouncedQuery, setDebouncedQuery] = useState('');
  const [caseSensitive, setCaseSensitive] = useState(false);
  const [activeIndex, setActiveIndex] = useState(-1);
  const [mdMatchCount, setMdMatchCount] = useState(0);
  const findInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setFindOpen(false);
    setQuery('');
    setDebouncedQuery('');
    setActiveIndex(-1);
    setMdMatchCount(0);
  }, [entryPath]);

  useEffect(() => {
    if (!query) {
      setDebouncedQuery('');
      return;
    }
    const timer = window.setTimeout(() => {
      setDebouncedQuery(query);
    }, 60);
    return () => window.clearTimeout(timer);
  }, [query]);

  const textSearch = useMemo(() => {
    if (!isTextKind || isMarkdownPreview || !debouncedQuery) {
      return { matches: [], truncated: false };
    }
    return findTextMatches(content, debouncedQuery, caseSensitive);
  }, [caseSensitive, content, debouncedQuery, isMarkdownPreview, isTextKind]);

  const totalMatches = isMarkdownPreview ? mdMatchCount : textSearch.matches.length;
  const truncated = isMarkdownPreview ? false : textSearch.truncated;

  useEffect(() => {
    if (!debouncedQuery || totalMatches === 0) {
      setActiveIndex(-1);
      return;
    }
    setActiveIndex((prev) => (prev < 0 || prev >= totalMatches ? 0 : prev));
  }, [debouncedQuery, totalMatches]);

  const revealTextareaMatch = useCallback(
    (index: number) => {
      if (isMarkdownPreview || index < 0) return;
      const match = textSearch.matches[index];
      const textarea = textareaRef.current;
      if (!match || !textarea) return;

      textarea.setSelectionRange(match.start, match.end);
      const computed = window.getComputedStyle(textarea);
      const lineHeight = Number.parseFloat(computed.lineHeight) || 19.5;
      const targetScrollTop = Math.max(
        0,
        match.line * lineHeight - Math.max(0, textarea.clientHeight / 3),
      );
      textarea.scrollTop = targetScrollTop;
      if (gutterRef.current) {
        gutterRef.current.scrollTop = targetScrollTop;
      }
    },
    [gutterRef, isMarkdownPreview, textSearch.matches, textareaRef],
  );

  useEffect(() => {
    if (findOpen && !isMarkdownPreview && activeIndex >= 0) {
      revealTextareaMatch(activeIndex);
    }
  }, [activeIndex, findOpen, isMarkdownPreview, revealTextareaMatch]);

  const openFind = useCallback(() => {
    if (!isTextKind) return;
    let prefill = '';
    if (!isMarkdownPreview && textareaRef.current) {
      const ta = textareaRef.current;
      if (ta.selectionEnd > ta.selectionStart) {
        const selected = ta.value.slice(ta.selectionStart, ta.selectionEnd);
        if (!selected.includes('\n') && selected.length <= 120) {
          prefill = selected;
        }
      }
    } else if (isMarkdownPreview) {
      const sel = window.getSelection()?.toString() ?? '';
      if (sel && !sel.includes('\n') && sel.length <= 120) {
        prefill = sel;
      }
    }
    if (prefill) {
      setQuery(prefill);
      setDebouncedQuery(prefill);
    }
    setFindOpen(true);
    requestAnimationFrame(() => {
      findInputRef.current?.focus();
      findInputRef.current?.select();
    });
  }, [isMarkdownPreview, isTextKind, textareaRef]);

  const closeFind = useCallback(() => {
    setFindOpen(false);
    requestAnimationFrame(() => {
      if (!isMarkdownPreview && textareaRef.current) {
        textareaRef.current.focus();
      } else {
        viewerRef.current?.focus();
      }
    });
  }, [isMarkdownPreview, textareaRef, viewerRef]);

  const step = useCallback(
    (delta: 1 | -1) => {
      if (totalMatches <= 0) return;
      setActiveIndex((prev) => {
        const next = stepMatchIndex(prev, totalMatches, delta);
        if (!isMarkdownPreview) {
          revealTextareaMatch(next);
        }
        return next;
      });
    },
    [isMarkdownPreview, revealTextareaMatch, totalMatches],
  );

  return {
    findOpen,
    findInputRef,
    query,
    debouncedQuery,
    caseSensitive,
    activeIndex,
    totalMatches,
    truncated,
    setQuery,
    toggleCaseSensitive: () => setCaseSensitive((prev) => !prev),
    setMdMatchCount,
    openFind,
    closeFind,
    nextMatch: () => step(1),
    prevMatch: () => step(-1),
  };
}
