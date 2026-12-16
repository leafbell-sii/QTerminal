import { useEffect, useState } from 'react';
import type { FavoriteNode } from '@/contracts/generated';
import type { Translator } from '@/shared/i18n';

type FavoriteFolderNode = Extract<FavoriteNode, { type: 'folder' }>;
type FavoriteBookmarkNode = Extract<FavoriteNode, { type: 'bookmark' }>;

function normalizePathKey(rawPath: string): string {
  const trimmed = rawPath.trim().replace(/\//g, '\\');
  if (!trimmed) return '';
  if (/^[a-zA-Z]:\\*$/.test(trimmed)) {
    return `${trimmed[0]!.toLowerCase()}:\\`;
  }
  return trimmed.replace(/\\+$/, '').toLowerCase();
}

function containsNodeId(nodes: readonly FavoriteNode[], targetId: string): boolean {
  for (const node of nodes) {
    if (node.id === targetId) return true;
    if (node.type === 'folder' && containsNodeId(node.children, targetId)) return true;
  }
  return false;
}

function isDescendant(
  nodes: readonly FavoriteNode[],
  ancestorId: string,
  candidateId: string,
): boolean {
  if (ancestorId === candidateId) return true;
  for (const node of nodes) {
    if (node.type === 'folder') {
      if (node.id === ancestorId) {
        return containsNodeId(node.children, candidateId);
      }
      if (isDescendant(node.children, ancestorId, candidateId)) return true;
    }
  }
  return false;
}

export type DropPlacement = 'before' | 'inside' | 'after';

interface DropTargetState {
  nodeId: string;
  parentFolderId: string | null;
  index: number;
  placement: DropPlacement;
}

interface ContextMenuState {
  node: FavoriteNode;
  parentFolderId: string | null;
  x: number;
  y: number;
}

export interface FavoriteTreeViewProps {
  nodes: readonly FavoriteNode[];
  allNodes: readonly FavoriteNode[];
  expandedFolderIds: ReadonlySet<string>;
  forceExpandAll?: boolean;
  currentPath?: string;
  onToggleFolder: (folderId: string) => void;
  onSelectBookmark?: (path: string, options?: { openInNewTab?: boolean }) => void;
  onStartEditNode: (node: FavoriteNode, parentFolderId: string | null) => void;
  onAddSubfolder: (parentFolderId: string) => void;
  onAddCurrentHere?: (parentFolderId: string) => void;
  onRemoveNode: (nodeId: string) => void;
  onMoveNode: (sourceId: string, targetParentId: string | null, targetIndex?: number) => void;
  t: Translator;
}

export function FavoriteTreeView({
  nodes,
  allNodes,
  expandedFolderIds,
  forceExpandAll = false,
  currentPath,
  onToggleFolder,
  onSelectBookmark,
  onStartEditNode,
  onAddSubfolder,
  onAddCurrentHere,
  onRemoveNode,
  onMoveNode,
  t,
}: FavoriteTreeViewProps) {
  const [draggingId, setDraggingId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTargetState | null>(null);
  const [ctxMenu, setCtxMenu] = useState<ContextMenuState | null>(null);

  const currentKey = currentPath ? normalizePathKey(currentPath) : null;

  useEffect(() => {
    if (!ctxMenu) return;
    const close = () => setCtxMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setCtxMenu(null);
      }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }, [ctxMenu]);

  const canDrop = (sourceId: string, target: DropTargetState): boolean => {
    if (sourceId === target.nodeId) return false;
    const destParent = target.placement === 'inside' ? target.nodeId : target.parentFolderId;
    if (destParent !== null && isDescendant(allNodes, sourceId, destParent)) {
      return false;
    }
    return true;
  };

  const handleDragOverRow = (
    e: React.DragEvent<HTMLDivElement>,
    node: FavoriteNode,
    parentFolderId: string | null,
    index: number,
  ) => {
    if (!draggingId) return;
    e.preventDefault();
    const rect = e.currentTarget.getBoundingClientRect();
    const relY = (e.clientY - rect.top) / Math.max(1, rect.height);
    let placement: DropPlacement;
    if (node.type === 'folder' && relY > 0.25 && relY < 0.75) {
      placement = 'inside';
    } else if (relY < 0.5) {
      placement = 'before';
    } else {
      placement = 'after';
    }
    const candidate: DropTargetState = { nodeId: node.id, parentFolderId, index, placement };
    if (canDrop(draggingId, candidate)) {
      e.dataTransfer.dropEffect = 'move';
      setDropTarget(candidate);
    } else {
      e.dataTransfer.dropEffect = 'none';
      setDropTarget(null);
    }
  };

  const handleDropRow = (e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    if (draggingId && dropTarget && canDrop(draggingId, dropTarget)) {
      if (dropTarget.placement === 'inside') {
        onMoveNode(draggingId, dropTarget.nodeId);
      } else {
        const targetIndex =
          dropTarget.placement === 'before' ? dropTarget.index : dropTarget.index + 1;
        onMoveNode(draggingId, dropTarget.parentFolderId, targetIndex);
      }
    }
    setDraggingId(null);
    setDropTarget(null);
  };

  const renderFolder = (
    folder: FavoriteFolderNode,
    parentFolderId: string | null,
    index: number,
    depth: number,
  ) => {
    const isExpanded = forceExpandAll || expandedFolderIds.has(folder.id);
    const dropHere = dropTarget?.nodeId === folder.id ? dropTarget.placement : null;

    return (
      <div key={folder.id} className="qt-fav-tree__branch">
        <div
          className={[
            'qt-fav-tree__row qt-fav-tree__row--folder',
            draggingId === folder.id ? 'qt-fav-tree__row--dragging' : '',
            dropHere ? `qt-fav-tree__row--drop-${dropHere}` : '',
          ]
            .filter(Boolean)
            .join(' ')}
          style={{ paddingLeft: `${8 + depth * 14}px` }}
          draggable
          onDragStart={(e) => {
            setDraggingId(folder.id);
            e.dataTransfer.effectAllowed = 'move';
            e.dataTransfer.setData('text/plain', folder.id);
          }}
          onDragEnd={() => {
            setDraggingId(null);
            setDropTarget(null);
          }}
          onDragOver={(e) => handleDragOverRow(e, folder, parentFolderId, index)}
          onDrop={handleDropRow}
          onClick={() => onToggleFolder(folder.id)}
          onContextMenu={(e) => {
            e.preventDefault();
            e.stopPropagation();
            setCtxMenu({ node: folder, parentFolderId, x: e.clientX, y: e.clientY });
          }}
        >
          <span className="qt-fav-tree__chevron">{isExpanded ? '▾' : '▸'}</span>
          <span className="qt-fav-tree__icon" aria-hidden="true">
            📁
          </span>
          <span className="qt-fav-tree__label">{folder.name}</span>
          <span className="qt-fav-tree__count">{folder.children.length}</span>
          <div className="qt-fav-tree__row-actions" onClick={(e) => e.stopPropagation()}>
            <button
              type="button"
              className="qt-fav-tree__icon-btn"
              title={t('favorites.addSubfolder')}
              onClick={() => onAddSubfolder(folder.id)}
            >
              +📁
            </button>
            <button
              type="button"
              className="qt-fav-tree__icon-btn"
              title={t('favorites.edit')}
              onClick={() => onStartEditNode(folder, parentFolderId)}
            >
              ✎
            </button>
            <button
              type="button"
              className="qt-fav-tree__icon-btn qt-fav-tree__icon-btn--danger"
              title={t('favorites.delete')}
              onClick={() => onRemoveNode(folder.id)}
            >
              ✕
            </button>
          </div>
        </div>

        {isExpanded && (
          <div className="qt-fav-tree__children">
            {folder.children.length === 0 ? (
              <div
                className="qt-fav-tree__empty-folder"
                style={{ paddingLeft: `${26 + depth * 14}px` }}
                onDragOver={(e) => {
                  if (!draggingId) return;
                  if (isDescendant(allNodes, draggingId, folder.id)) return;
                  e.preventDefault();
                  setDropTarget({
                    nodeId: folder.id,
                    parentFolderId,
                    index,
                    placement: 'inside',
                  });
                }}
                onDrop={handleDropRow}
              >
                {t('favorites.emptyFolder')}
              </div>
            ) : (
              renderList(folder.children, folder.id, depth + 1)
            )}
          </div>
        )}
      </div>
    );
  };

  const renderBookmark = (
    bookmark: FavoriteBookmarkNode,
    parentFolderId: string | null,
    index: number,
    depth: number,
  ) => {
    const isActive = Boolean(currentKey && normalizePathKey(bookmark.path) === currentKey);
    const dropHere = dropTarget?.nodeId === bookmark.id ? dropTarget.placement : null;

    return (
      <div
        key={bookmark.id}
        data-favorite-path={bookmark.path}
        className={[
          'qt-fav-tree__row',
          isActive ? 'qt-fav-tree__row--active' : '',
          draggingId === bookmark.id ? 'qt-fav-tree__row--dragging' : '',
          dropHere ? `qt-fav-tree__row--drop-${dropHere}` : '',
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ paddingLeft: `${8 + depth * 14}px` }}
        title={bookmark.path}
        draggable
        onDragStart={(e) => {
          setDraggingId(bookmark.id);
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', bookmark.id);
        }}
        onDragEnd={() => {
          setDraggingId(null);
          setDropTarget(null);
        }}
        onDragOver={(e) => handleDragOverRow(e, bookmark, parentFolderId, index)}
        onDrop={handleDropRow}
        onClick={(e) => {
          onSelectBookmark?.(bookmark.path, { openInNewTab: e.ctrlKey || e.metaKey });
        }}
        onAuxClick={(e) => {
          if (e.button === 1) {
            e.preventDefault();
            onSelectBookmark?.(bookmark.path, { openInNewTab: true });
          }
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          setCtxMenu({ node: bookmark, parentFolderId, x: e.clientX, y: e.clientY });
        }}
      >
        <span className="qt-fav-tree__chevron-spacer" aria-hidden="true" />
        <span className="qt-fav-tree__icon qt-fav-tree__icon--star" aria-hidden="true">
          ★
        </span>
        <div className="qt-fav-tree__text">
          <span className="qt-fav-tree__label">{bookmark.label}</span>
          <span className="qt-fav-tree__path">{bookmark.path}</span>
        </div>
        <div className="qt-fav-tree__row-actions" onClick={(e) => e.stopPropagation()}>
          <button
            type="button"
            className="qt-fav-tree__icon-btn"
            title={t('favorites.edit')}
            onClick={() => onStartEditNode(bookmark, parentFolderId)}
          >
            ✎
          </button>
          <button
            type="button"
            className="qt-fav-tree__icon-btn qt-fav-tree__icon-btn--danger"
            title={t('favorites.delete')}
            onClick={() => onRemoveNode(bookmark.id)}
          >
            ✕
          </button>
        </div>
      </div>
    );
  };

  const renderList = (
    list: readonly FavoriteNode[],
    parentFolderId: string | null,
    depth: number,
  ) =>
    list.map((node, index) =>
      node.type === 'folder'
        ? renderFolder(node, parentFolderId, index, depth)
        : renderBookmark(node, parentFolderId, index, depth),
    );

  if (nodes.length === 0) {
    return <div className="qt-fav-tree__empty">{t('favorites.empty')}</div>;
  }

  return (
    <div className="qt-fav-tree" role="tree">
      {renderList(nodes, null, 0)}

      {ctxMenu && (
        <div
          className="qt-explorer-menu"
          style={{
            left: Math.min(ctxMenu.x, window.innerWidth - 180),
            top: Math.min(ctxMenu.y, window.innerHeight - 180),
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          {ctxMenu.node.type === 'bookmark' ? (
            <>
              {onSelectBookmark && (
                <>
                  <button
                    type="button"
                    className="qt-explorer-menu__item"
                    onClick={() => {
                      const path = (ctxMenu.node as FavoriteBookmarkNode).path;
                      setCtxMenu(null);
                      onSelectBookmark(path, { openInNewTab: false });
                    }}
                  >
                    {t('explorer.menuOpen')}
                  </button>
                  <button
                    type="button"
                    className="qt-explorer-menu__item"
                    onClick={() => {
                      const path = (ctxMenu.node as FavoriteBookmarkNode).path;
                      setCtxMenu(null);
                      onSelectBookmark(path, { openInNewTab: true });
                    }}
                  >
                    {t('favorites.openInNewTab')}
                  </button>
                  <div className="qt-explorer-menu__sep" />
                </>
              )}
            </>
          ) : (
            <>
              <button
                type="button"
                className="qt-explorer-menu__item"
                onClick={() => {
                  const id = ctxMenu.node.id;
                  setCtxMenu(null);
                  onAddSubfolder(id);
                }}
              >
                {t('favorites.addSubfolder')}
              </button>
              {onAddCurrentHere && (
                <button
                  type="button"
                  className="qt-explorer-menu__item"
                  onClick={() => {
                    const id = ctxMenu.node.id;
                    setCtxMenu(null);
                    onAddCurrentHere(id);
                  }}
                >
                  {t('favorites.addCurrentHere')}
                </button>
              )}
              <div className="qt-explorer-menu__sep" />
            </>
          )}

          <button
            type="button"
            className="qt-explorer-menu__item"
            onClick={() => {
              const target = ctxMenu;
              setCtxMenu(null);
              onStartEditNode(target.node, target.parentFolderId);
            }}
          >
            {t('favorites.edit')}
          </button>
          <button
            type="button"
            className="qt-explorer-menu__item qt-explorer-menu__item--danger"
            onClick={() => {
              const id = ctxMenu.node.id;
              setCtxMenu(null);
              onRemoveNode(id);
            }}
          >
            {t('favorites.delete')}
          </button>
        </div>
      )}
    </div>
  );
}
