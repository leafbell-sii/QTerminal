import { useEffect, useRef, useState } from 'react';
import { dispatchCommand } from '@/domain/commands';
import { collectWorkspaceRunningSessions, type WorkspaceId } from '@/domain/workspace';
import type { Translator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import './workspace.css';

interface WorkspaceTabBarProps {
  t: Translator;
  embedded?: boolean;
}

interface TabMenuState {
  workspaceId: WorkspaceId;
  x: number;
  y: number;
}

export function WorkspaceTabBar({ t, embedded = false }: WorkspaceTabBarProps) {
  const workspaces = useLayoutStore((s) => s.workspaces);
  const activeWorkspaceId = useLayoutStore((s) => s.activeWorkspaceId);
  const duplicateWorkspace = useLayoutStore((s) => s.duplicateWorkspace);
  const terminalSessions = useTerminalStore((s) => s.sessions);
  const unreadNotifications = useTerminalStore((s) => s.unreadNotifications);
  const preventSleepSessionIds = useTerminalStore((s) => s.preventSleepSessionIds);

  const [editingId, setEditingId] = useState<WorkspaceId | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const [menu, setMenu] = useState<TabMenuState | null>(null);
  const [dragFromIdx, setDragFromIdx] = useState<number | null>(null);
  const [dragOverIdx, setDragOverIdx] = useState<number | null>(null);

  const tabsRef = useRef<HTMLDivElement | null>(null);
  const editInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (editingId && editInputRef.current) {
      editInputRef.current.focus();
      editInputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setMenu(null);
      }
    };
    window.addEventListener('pointerdown', close);
    window.addEventListener('keydown', onKey, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', close);
      window.removeEventListener('keydown', onKey, { capture: true });
    };
  }, [menu]);

  const startRename = (wsId: WorkspaceId, currentName: string) => {
    setEditingId(wsId);
    setEditDraft(currentName);
  };

  const commitRename = () => {
    if (editingId && editDraft.trim()) {
      dispatchCommand('workspace.rename', { workspaceId: editingId, name: editDraft.trim() });
    }
    setEditingId(null);
  };

  const handlePointerDragStart = (index: number, e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 || editingId !== null) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest('button, input')) return;

    const startX = e.clientX;
    let dragging = false;
    let currentOver: number | null = null;

    const onMove = (ev: PointerEvent) => {
      if ((ev.buttons & 1) === 0) {
        cleanup();
        return;
      }
      if (!dragging && Math.abs(ev.clientX - startX) < 6) {
        return;
      }
      if (!dragging) {
        dragging = true;
        setDragFromIdx(index);
      }
      const el = document.elementFromPoint(ev.clientX, ev.clientY);
      const tabEl = el?.closest<HTMLElement>('[data-workspace-tab-index]');
      const overIdx = tabEl ? Number(tabEl.dataset.workspaceTabIndex) : null;
      if (overIdx !== null && !Number.isNaN(overIdx)) {
        currentOver = overIdx;
        setDragOverIdx(overIdx);
      }
    };

    const cleanup = () => {
      window.removeEventListener('pointermove', onMove, true);
      window.removeEventListener('pointerup', onUp, true);
      window.removeEventListener('pointercancel', cleanup, true);
      setDragFromIdx(null);
      setDragOverIdx(null);
    };

    const onUp = () => {
      const targetIdx = currentOver;
      cleanup();
      if (dragging && targetIdx !== null && targetIdx !== index) {
        dispatchCommand('workspace.reorder', { fromIndex: index, toIndex: targetIdx });
      }
    };

    window.addEventListener('pointermove', onMove, true);
    window.addEventListener('pointerup', onUp, true);
    window.addEventListener('pointercancel', cleanup, true);
  };

  return (
    <nav
      className={`qt-ws-bar ${embedded ? 'qt-ws-bar--embedded' : ''}`}
      aria-label={t('workspace.barLabel')}
      data-tauri-drag-region={embedded ? '' : undefined}
    >
      <div
        ref={tabsRef}
        className="qt-ws-bar__tabs"
        role="tablist"
        data-tauri-drag-region={embedded ? '' : undefined}
        onWheel={(e) => {
          if (tabsRef.current && Math.abs(e.deltaY) > Math.abs(e.deltaX)) {
            tabsRef.current.scrollLeft += e.deltaY;
          }
        }}
      >
        {workspaces.map((ws, index) => {
          const isActive = ws.id === activeWorkspaceId;
          const isEditing = editingId === ws.id;
          const summary = collectWorkspaceRunningSessions(ws, terminalSessions);
          const runningCount = summary.runningSessionIds.length;
          const hasElevated = summary.elevatedSessionIds.length > 0;
          const preventSleepCount = summary.runningSessionIds.filter((id) =>
            preventSleepSessionIds.includes(id),
          ).length;
          const hasUnreadNotification = Object.values(ws.panes).some((pane) =>
            pane.tabs.some(
              (tab) =>
                Boolean(tab.terminalSessionId) &&
                Boolean(unreadNotifications[tab.terminalSessionId!]),
            ),
          );
          const isDragging = dragFromIdx === index;
          const isDropTarget = dragOverIdx === index && dragFromIdx !== null && dragFromIdx !== index;

          return (
            <div
              key={ws.id}
              role="tab"
              aria-selected={isActive}
              data-workspace-id={ws.id}
              data-workspace-tab-index={index}
              className={[
                'qt-ws-tab',
                isActive ? 'qt-ws-tab--active' : '',
                isDragging ? 'qt-ws-tab--dragging' : '',
                isDropTarget ? 'qt-ws-tab--drop-target' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              title={`${ws.name} (Alt+${Math.min(index + 1, 9)})`}
              onPointerDown={(e) => handlePointerDragStart(index, e)}
              onClick={() => {
                if (!isEditing) {
                  dispatchCommand('workspace.select', { workspaceId: ws.id });
                }
              }}
              onDoubleClick={() => startRename(ws.id, ws.name)}
              onContextMenu={(e) => {
                e.preventDefault();
                e.stopPropagation();
                setMenu({ workspaceId: ws.id, x: e.clientX, y: e.clientY });
              }}
            >
              {runningCount > 0 && (
                <span
                  className="qt-ws-tab__running"
                  title={t('workspace.runningTerminals', { count: runningCount })}
                >
                  <span className="qt-status-dot" />
                  <span className="qt-ws-tab__count">{runningCount}</span>
                </span>
              )}
              {hasUnreadNotification && (
                <span
                  className="qt-tab-notify-dot"
                  title={t('terminal.notificationUnread')}
                  aria-label={t('terminal.notificationUnread')}
                />
              )}
              {preventSleepCount > 0 && (
                <span
                  className="qt-ws-tab__awake"
                  title={t('terminal.preventSleepWorkspaceHint', { count: preventSleepCount })}
                >
                  ☀
                </span>
              )}
              {hasElevated && (
                <span className="qt-elevated-badge" title={t('pane.elevatedBadge')}>
                  ⚡
                </span>
              )}
              {ws.broadcastEnabled && (
                <span className="qt-ws-tab__bc" title={t('toolbar.broadcast')}>
                  BC
                </span>
              )}

              {isEditing ? (
                <input
                  ref={editInputRef}
                  className="qt-ws-tab__input"
                  value={editDraft}
                  onChange={(e) => setEditDraft(e.target.value)}
                  onBlur={commitRename}
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      commitRename();
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      setEditingId(null);
                    }
                  }}
                />
              ) : (
                <span className="qt-ws-tab__label">{ws.name}</span>
              )}

              <button
                type="button"
                className="qt-ws-tab__close"
                aria-label={t('workspace.closeTab')}
                title={t('workspace.closeTab')}
                onMouseDown={(e) => e.preventDefault()}
                onClick={(e) => {
                  e.stopPropagation();
                  dispatchCommand('workspace.close', { workspaceId: ws.id });
                }}
              >
                ×
              </button>
            </div>
          );
        })}

        <button
          type="button"
          className="qt-ws-bar__add"
          aria-label={t('workspace.newTab')}
          title={t('workspace.newTab')}
          onMouseDown={(e) => e.preventDefault()}
          onClick={() => dispatchCommand('workspace.new', {})}
        >
          +
        </button>
      </div>

      {menu && (
        <div
          className="qt-ws-menu"
          style={{
            left: Math.min(menu.x, window.innerWidth - 170),
            top: Math.min(menu.y, window.innerHeight - 150),
          }}
          onPointerDown={(e) => e.stopPropagation()}
          onContextMenu={(e) => e.preventDefault()}
        >
          <button
            type="button"
            className="qt-ws-menu__item"
            onClick={() => {
              const target = workspaces.find((w) => w.id === menu.workspaceId);
              setMenu(null);
              if (target) startRename(target.id, target.name);
            }}
          >
            {t('workspace.menuRename')}
          </button>
          <button
            type="button"
            className="qt-ws-menu__item"
            onClick={() => {
              const id = menu.workspaceId;
              setMenu(null);
              duplicateWorkspace(id);
            }}
          >
            {t('workspace.menuDuplicate')}
          </button>
          <div className="qt-ws-menu__sep" />
          <button
            type="button"
            className="qt-ws-menu__item qt-ws-menu__item--danger"
            onClick={() => {
              const id = menu.workspaceId;
              setMenu(null);
              dispatchCommand('workspace.close', { workspaceId: id });
            }}
          >
            {t('workspace.menuClose')}
          </button>
        </div>
      )}
    </nav>
  );
}
