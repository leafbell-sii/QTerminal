import { Fragment, useMemo } from 'react';
import {
  parseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
  type MarkdownListBlock,
} from '@/domain/explorer';

interface MarkdownPreviewProps {
  source: string;
  onOpenExternal?: (url: string) => void;
}

function renderInline(
  nodes: readonly MarkdownInline[],
  keyPrefix: string,
  onOpenExternal?: (url: string) => void,
) {
  return nodes.map((node, idx) => {
    const key = `${keyPrefix}-${idx}`;
    switch (node.type) {
      case 'text':
        return <Fragment key={key}>{node.value}</Fragment>;
      case 'code':
        return (
          <code key={key} className="qt-md-inline-code">
            {node.value}
          </code>
        );
      case 'strong':
        return <strong key={key}>{renderInline(node.children, key, onOpenExternal)}</strong>;
      case 'em':
        return <em key={key}>{renderInline(node.children, key, onOpenExternal)}</em>;
      case 'del':
        return <del key={key}>{renderInline(node.children, key, onOpenExternal)}</del>;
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
            {node.text}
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
                  {renderInline(item.children, itemKey, onOpenExternal)}
                </span>
              </div>
            ) : (
              <span className="qt-md-text">
                {renderInline(item.children, itemKey, onOpenExternal)}
              </span>
            )}
            {item.subLists.map((sub, subIdx) =>
              renderListBlock(sub, `${itemKey}-sub-${subIdx}`, onOpenExternal),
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
) {
  const key = `b-${idx}`;
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.level}` as const;
      return <Tag key={key}>{renderInline(block.children, key, onOpenExternal)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{renderInline(block.children, key, onOpenExternal)}</p>;
    case 'code':
      return (
        <div key={key} className="qt-md-codeblock">
          {block.language && <span className="qt-md-codeblock__lang">{block.language}</span>}
          <pre>
            <code>{block.code}</code>
          </pre>
        </div>
      );
    case 'blockquote':
      return (
        <blockquote key={key}>
          {block.lines.map((line, i) => (
            <p key={`${key}-q-${i}`}>{renderInline(line, `${key}-q-${i}`, onOpenExternal)}</p>
          ))}
        </blockquote>
      );
    case 'list':
      return renderListBlock(block, key, onOpenExternal);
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
                      {renderInline(cell, `${key}-th-${cIdx}`, onOpenExternal)}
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
                        {renderInline(cell, `${key}-td-${rIdx}-${cIdx}`, onOpenExternal)}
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

export function MarkdownPreview({ source, onOpenExternal }: MarkdownPreviewProps) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);

  return (
    <article className="qt-md-preview">
      {blocks.map((block, idx) => renderBlock(block, idx, onOpenExternal))}
    </article>
  );
}
