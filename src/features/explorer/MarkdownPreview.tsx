import { Fragment, useMemo } from 'react';
import {
  parseMarkdown,
  type MarkdownBlock,
  type MarkdownInline,
} from '@/domain/explorer';

interface MarkdownPreviewProps {
  source: string;
}

function renderInline(nodes: readonly MarkdownInline[], keyPrefix: string) {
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
        return <strong key={key}>{renderInline(node.children, key)}</strong>;
      case 'em':
        return <em key={key}>{renderInline(node.children, key)}</em>;
      case 'del':
        return <del key={key}>{renderInline(node.children, key)}</del>;
      case 'link':
        return (
          <a key={key} href={node.href} target="_blank" rel="noreferrer" className="qt-md-link">
            {node.text}
          </a>
        );
    }
  });
}

function renderBlock(block: MarkdownBlock, idx: number) {
  const key = `b-${idx}`;
  switch (block.type) {
    case 'heading': {
      const Tag = `h${block.level}` as const;
      return <Tag key={key}>{renderInline(block.children, key)}</Tag>;
    }
    case 'paragraph':
      return <p key={key}>{renderInline(block.children, key)}</p>;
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
            <p key={`${key}-q-${i}`}>{renderInline(line, `${key}-q-${i}`)}</p>
          ))}
        </blockquote>
      );
    case 'list': {
      const ListTag = block.ordered ? 'ol' : 'ul';
      return (
        <ListTag key={key} className="qt-md-list">
          {block.items.map((item, i) => (
            <li key={`${key}-li-${i}`} className={item.checked !== null ? 'qt-md-task' : undefined}>
              {item.checked !== null && (
                <input type="checkbox" checked={item.checked} readOnly tabIndex={-1} />
              )}
              <span>{renderInline(item.children, `${key}-li-${i}`)}</span>
            </li>
          ))}
        </ListTag>
      );
    }
    case 'table':
      return (
        <div key={key} className="qt-md-table-wrap">
          <table className="qt-md-table">
            <thead>
              <tr>
                {block.headers.map((cell, cIdx) => (
                  <th key={`${key}-th-${cIdx}`}>{renderInline(cell, `${key}-th-${cIdx}`)}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {block.rows.map((row, rIdx) => (
                <tr key={`${key}-tr-${rIdx}`}>
                  {row.map((cell, cIdx) => (
                    <td key={`${key}-td-${rIdx}-${cIdx}`}>
                      {renderInline(cell, `${key}-td-${rIdx}-${cIdx}`)}
                    </td>
                  ))}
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

export function MarkdownPreview({ source }: MarkdownPreviewProps) {
  const blocks = useMemo(() => parseMarkdown(source), [source]);

  return <article className="qt-md-preview">{blocks.map(renderBlock)}</article>;
}
