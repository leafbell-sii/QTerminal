import { useEffect, useRef, useState } from 'react';
import { dispatchCommand } from '@/domain/commands';
import {
  resolvePaneTabLabel,
  resolvePaneTabTooltip,
  type PaneId,
  type PaneTab,
  type TabId,
} from '@/domain/layout';
import type { Translator } from '@/shared/i18n';
import { useTerminalStore } from '@/stores/terminalStore';

interface PaneTabBarProps {
  paneId: PaneId;
  tabs: readonly PaneTab[];
  activeTabId: TabId;
  renamingTabId?: TabId | null;
  onSelectTab: (paneId: PaneId, tabId: TabId) => void;
  onStartRenameTab?: (tabId: TabId) => void;
  onFinishRenameTab?: () => void;
  onTabContextMenu?: (tab: PaneTab, event: React.MouseEvent) => void;
  onContextMenu?: (event: React.MouseEvent) => void;
  t: Translator;
}

export function PaneTabBar({
  paneId,
  tabs,
  activeTabId,
  renamingTabId,
  onSelectTab,
  onStartRenameTab,
  onFinishRenameTab,
  onTabContextMenu,
  onContextMenu,
  t,
}: PaneTabBarProps) {
  const sessions = useTerminalStore((s) => s.sessions);
  const profiles = useTerminalStore((s) => s.profiles);
  const unreadNotifications = useTerminalStore((s) => s.unreadNotifications);

  const [localEditingTabId, setLocalEditingTabId] = useState<TabId | null>(null);
  const [editDraft, setEditDraft] = useState('');
  const editInputRef = useRef<HTMLInputElement | null>(null);

  const activeEditingTabId = renamingTabId ?? localEditingTabId;

  useEffect(() => {
    if (!activeEditingTabId) return;
    const target = tabs.find((item) => item.id === activeEditingTabId);
    if (!target) {
      setLocalEditingTabId(null);
      onFinishRenameTab?.();
      return;
    }
    const sessionTitle = target.terminalSessionId
      ? sessions[target.terminalSessionId]?.title ?? null
      : null;
    setEditDraft(target.customTitle?.trim() || resolvePaneTabLabel(target, sessionTitle));
    requestAnimationFrame(() => {
      const input = editInputRef.current;
      if (input) {
        input.focus();
        input.select();
      }
    });
    // Only re-initialize draft when the tab being edited changes.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeEditingTabId]);

  const beginEdit = (tab: PaneTab) => {
    if (onStartRenameTab) {
      onStartRenameTab(tab.id);
    } else {
      setLocalEditingTabId(tab.id);
    }
  };

  const endEdit = () => {
    setLocalEditingTabId(null);
    onFinishRenameTab?.();
  };

  const commitEdit = (tabId: TabId) => {
    const trimmed = editDraft.trim();
    dispatchCommand('tab.rename', {
      paneId,
      tabId,
      title: trimmed.length > 0 ? trimmed : null,
    });
    endEdit();
  };

  return (
    <div className="qt-pane-tabbar" onContextMenu={onContextMenu}>
      <div className="qt-pane-tabbar__tabs" role="tablist">
        {tabs.map((tab) => {
          const isActive = tab.id === activeTabId;
          const isEditing = activeEditingTabId === tab.id;
          const sessionMeta = tab.terminalSessionId ? sessions[tab.terminalSessionId] : undefined;
          const sessionTitle = sessionMeta?.title ?? null;
          const matchedProfile = profiles.find(
            (p) => p.id === tab.shellProfileId || p.id === `auto:${tab.shellProfileId}`,
          );
          const tabLabel = resolvePaneTabLabel(tab, sessionTitle);
          const tabTooltip = resolvePaneTabTooltip(tab, sessionTitle, matchedProfile?.name ?? null);
          const hasHiddenTerminal =
            tab.activeView === 'explorer' && tab.terminalSessionId !== null;
          const hasUnreadNotification = Boolean(
            tab.terminalSessionId && unreadNotifications[tab.terminalSessionId],
          );

          return (
            <div
              key={tab.id}
              role="tab"
              aria-selected={isActive}
              className={`qt-pane-tab ${isActive ? 'qt-pane-tab--active' : ''}`}
              onClick={() => {
                if (!isEditing) {
                  onSelectTab(paneId, tab.id);
                }
              }}
              onDoubleClick={(event) => {
                event.stopPropagation();
                beginEdit(tab);
              }}
              onContextMenu={(event) => {
                if (onTabContextMenu) {
                  onTabContextMenu(tab, event);
                }
              }}
              title={tabTooltip}
            >
              {hasHiddenTerminal && (
                <span
                  className="qt-status-dot"
                  title={t('pane.runningBackground')}
                  aria-label={t('pane.runningBackground')}
                />
              )}
              {hasUnreadNotification && (
                <span
                  className="qt-tab-notify-dot"
                  title={t('terminal.notificationUnread')}
                  aria-label={t('terminal.notificationUnread')}
                />
              )}
              {tab.elevated && (
                <span className="qt-elevated-badge" title={t('pane.elevatedBadge')}>
                  ⚡
                </span>
              )}
              {isEditing ? (
                <input
                  ref={editInputRef}
                  className="qt-pane-tab__input"
                  value={editDraft}
                  placeholder={t('pane.tabRenamePlaceholder')}
                  onChange={(e) => setEditDraft(e.target.value)}
                  onBlur={() => commitEdit(tab.id)}
                  onClick={(e) => e.stopPropagation()}
                  onDoubleClick={(e) => e.stopPropagation()}
                  onPointerDown={(e) => e.stopPropagation()}
                  onKeyDown={(e) => {
                    e.stopPropagation();
                    if (e.key === 'Enter' && !e.nativeEvent.isComposing) {
                      e.preventDefault();
                      commitEdit(tab.id);
                    } else if (e.key === 'Escape') {
                      e.preventDefault();
                      endEdit();
                    }
                  }}
                />
              ) : (
                <span className="qt-pane-tab__label">{tabLabel}</span>
              )}
              <button
                type="button"
                className="qt-pane-tab__close"
                aria-label={t('pane.closeTab')}
                title={t('pane.closeTab')}
                onMouseDown={(event) => event.preventDefault()}
                onClick={(event) => {
                  event.stopPropagation();
                  dispatchCommand('tab.close', { paneId, tabId: tab.id });
                }}
              >
                ×
              </button>
            </div>
          );
        })}
      </div>

      <button
        type="button"
        className="qt-pane-tabbar__add"
        aria-label={t('pane.newTab')}
        title={t('pane.newTab')}
        onMouseDown={(event) => event.preventDefault()}
        onClick={(event) => {
          event.stopPropagation();
          dispatchCommand('tab.new', { paneId });
        }}
      >
        +
      </button>
    </div>
  );
}
