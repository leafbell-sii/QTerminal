import { Fragment, useEffect, useMemo, useRef, type ReactNode } from 'react';
import {
  parseMarkdown,
  splitTextWithSearchHighlights,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownListBlock,
} from '@/domain/explorer';

interface MarkdownPreviewProps {
  source: string;
  onOpenExternal?: (url: string) => void;
  searchQuery?: string;
  caseSensitive?: boolean;
  activeMatchIndex?: number;
  onMatchCountChange?: (count: number) => void;
}

interface SearchRenderCtx {
  query: string;
  caseSensitive: boolean;
  activeMatchIndex: number;
  counter: { count: number };
}

function renderHighlightedText(
  text: string,
  keyPrefix: string,
  search?: SearchRenderCtx,
): ReactNode {
  if (!search || !search.query) {
    return text;
  }
  const segments = splitTextWithSearchHighlights(
    text,
    search.query,
    search.caseSensitive,
    search.counter,
  );
  if (segments.length === 1 && segments[0]?.matchIndex === null) {
    return text;
  }
  return segments.map((seg, i) => {
    if (seg.matchIndex === null) {
      return <Fragment key={`${keyPrefix}-t-${i}`}>{seg.text}</Fragment>;
    }
    const isActive = seg.matchIndex === search.activeMatchIndex;
    return (
      <mark
        key={`${keyPrefix}-m-${seg.matchIndex}`}
        data-match-idx={seg.matchIndex}
        className={`qt-md-mark ${isActive ? 'qt-md-mark--active' : ''}`}
      >
        {seg.text}
      </mark>
    );
  });
}

function renderInline(
  nodes: readonly MarkdownInline[],
  keyPrefix: string,
  onOpenExternal?: (url: string) => void,
  search?: SearchRenderCtx,
) {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{renderHighlightedText(node.value, key, search)}</Fragment>;
      case 'code':
        return (
          <code key={key} className="qt-md-inline-code">
            {renderHighlightedText(node.value, key, search)}
          </code>
        );
      case 'strong':
        return (
          <strong key={key}>{renderInline(node.children, key, onOpenExternal, search)}</strong>
        );
      case 'em':
        return <em key={key}>{renderInline(node.children, key, onOpenExternal, search)}</em>;
      case 'del':
        return <del key={key}>{renderInline(node.children, key, onOpenExternal, search)}</del>;
      case 'link':
        return (
          <a
            key={key}
            href={node.href}
            target="_blank"
            rel="noreferrer"
            className="qt-md-link"
            onClick={(e) => {
              if (onOpenExternal) {
                e.preventDefault();
                onOpenExternal(node.href);
              }
            }}
          >
            {renderHighlightedText(node.text, key, search)}
          </a>
        );
      case 'image':
        return (
          <img
            key={key}
            src={node.src}
            alt={node.alt}
            className="qt-md-img"
            loading="lazy"
          />
        );
    }
  });
}

function renderListBlock(
  block: MarkdownListBlock,
  key: string,
  onOpenExternal?: (url: string) => void,
  search?: SearchRenderCtx,
) {
  const ListTag = block.ordered ? 'ol' : 'ul';
  return (
    <ListTag
      key={key}
      className="qt-md-list"
      start={block.ordered && block.start && block.start !== 1 ? block.start : undefined}
    >
      {block.items.map((item, i) => {
        const itemKey = `${key}-li-${i}`;
        return (
          <li key={itemKey} className={item.checked !== null ? 'qt-md-task' : undefined}>
            {item.checked !== null ? (
              <div className="qt-md-task__row">
                <input type="checkbox" checked={item.checked} readOnly tabIndex={-1} />
                <span className="qt-md-text">
                  {renderInline(item.children, itemKey, onOpenExternal, search)}
                </span>
              </div>
            ) : (
              <span className="qt-md-text">
                {renderInline(item.children, itemKey, onOpenExternal, search)}
              </span>
            )}
            {item.subLists.map((sub, subIdx) =>
              renderListBlock(sub, `${itemKey}-sub-${subIdx}`, onOpenExternal, search),
            )}
          </li>
        );
      })}
    </ListTag>
  );
}

function renderBlock(
  block: MarkdownBlock,
  idx: number,
  onOpenExternal?: (url: string) => void,
  search?: SearchRenderCtx,
) {
  const key = `b-${idx}`;
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.level}` as const;
      return <Tag key={key}>{renderInline(block.children, key, onOpenExternal, search)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{renderInline(block.children, key, onOpenExternal, search)}</p>;
    case 'code':
      return (
        <div key={key} className="qt-md-codeblock">
          {block.language && <span className="qt-md-codeblock__lang">{block.language}</span>}
          <pre>
            <code>{renderHighlightedText(block.code, `${key}-code`, search)}</code>
          </pre>
        </div>
      );
    case 'blockquote':
      return (
        <blockquote key={key}>
          {block.lines.map((line, i) => (
            <p key={`${key}-q-${i}`}>
              {renderInline(line, `${key}-q-${i}`, onOpenExternal, search)}
            </p>
          ))}
        </blockquote>
      );
    case 'list':
      return renderListBlock(block, key, onOpenExternal, search);
    case 'table':
      return (
        <div key={key} className="qt-md-table-wrap">
          <table className="qt-md-table">
            <thead>
              <tr>
                {block.headers.map((cell, cIdx) => {
                  const align = block.alignments[cIdx] ?? undefined;
                  return (
                    <th key={`${key}-th-${cIdx}`} style={align ? { textAlign: align } : undefined}>
                      {renderInline(cell, `${key}-th-${cIdx}`, onOpenExternal, search)}
                    </th>
                  );
                })}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={`${key}-tr-${rIdx}`}>
                  {row.map((cell, cIdx) => {
                    const align = block.alignments[cIdx] ?? undefined;
                    return (
                      <td
                        key={`${key}-td-${rIdx}-${cIdx}`}
                        style={align ? { textAlign: align } : undefined}
                      >
                        {renderInline(cell, `${key}-td-${rIdx}-${cIdx}`, onOpenExternal, search)}
                      </td>
                    );
                  })}
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      );
    case 'hr':
      return <hr key={key} />;
  }
}

export function MarkdownPreview({
  source,
  onOpenExternal,
  searchQuery = '',
  caseSensitive = false,
  activeMatchIndex = -1,
  onMatchCountChange,
}: MarkdownPreviewProps) {
  const articleRef = useRef<HTMLElement | null>(null);
  const blocks = useMemo(() => parseMarkdown(source), [source]);

  const { rendered, matchCount } = useMemo(() => {
    const searchCtx: SearchRenderCtx | undefined = searchQuery
      ? {
          query: searchQuery,
          caseSensitive,
          activeMatchIndex,
          counter: { count: 0 },
        }
      : undefined;
    const nodes = blocks.map((block, idx) => renderBlock(block, idx, onOpenExternal, searchCtx));
    return {
      rendered: nodes,
      matchCount: searchCtx?.counter.count ?? 0,
    };
  }, [activeMatchIndex, blocks, caseSensitive, onOpenExternal, searchQuery]);

  useEffect(() => {
    onMatchCountChange?.(matchCount);
  }, [matchCount, onMatchCountChange]);

  useEffect(() => {
    if (!searchQuery || activeMatchIndex < 0) return;
    const el = articleRef.current?.querySelector<HTMLElement>(
      `[data-match-idx="${activeMatchIndex}"]`,
    );
    if (el && typeof el.scrollIntoView === 'function') {
      el.scrollIntoView({ block: 'center', behavior: 'auto' });
    }
  }, [activeMatchIndex, searchQuery]);

  return (
    <article ref={articleRef} className="qt-md-preview">
      {rendered}
    </article>
  );
}
