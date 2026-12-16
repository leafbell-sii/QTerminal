import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, describe, expect, it } from 'vitest';
import { commandBus } from '@/domain/commands';
import { createTranslator } from '@/shared/i18n';
import { createDefaultTab } from '@/stores/layoutStore';
import { useTerminalStore } from '@/stores/terminalStore';
import { PaneTabBar } from './PaneTabBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('PaneTabBar browser-style new tab button & tab naming', () => {
  const hosts: HTMLDivElement[] = [];

  afterEach(() => {
    for (const host of hosts) {
      host.remove();
    }
    hosts.length = 0;
    useTerminalStore.getState().resetTerminalStore();
  });

  it('places the add-tab button immediately after the tablist and prevents focus retention on mousedown', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);

    const tab1 = createDefaultTab('pane-1', { id: 'pane-1-tab-1', path: 'C:\\Alpha' });
    const tab2 = createDefaultTab('pane-1', { id: 'pane-1-tab-2', path: 'C:\\Beta' });

    act(() => {
      root.render(
        <PaneTabBar
          paneId="pane-1"
          tabs={[tab1, tab2]}
          activeTabId={tab1.id}
          onSelectTab={() => {}}
          t={createTranslator('ko')}
        />,
      );
    });

    const tabbar = host.querySelector('.qt-pane-tabbar')!;
    const tablist = tabbar.children[0] as HTMLElement;
    const addBtn = tabbar.children[1] as HTMLButtonElement;

    expect(tablist.getAttribute('role')).toBe('tablist');
    expect(tablist.querySelectorAll('[role="tab"]').length).toBe(2);
    expect(addBtn.classList.contains('qt-pane-tabbar__add')).toBe(true);

    const md = new MouseEvent('mousedown', { bubbles: true, cancelable: true });
    addBtn.dispatchEvent(md);
    expect(md.defaultPrevented).toBe(true);

    act(() => {
      root.unmount();
    });
  });

  it('shows "Terminal" by default, reflects running app title, and prioritizes customTitle', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);

    useTerminalStore.getState().registerSession({
      sessionId: 'bg-1',
      pid: 1001,
      shellProfileId: 'auto:pwsh',
      elevated: false,
      title: 'Claude Code',
    });

    const defaultTermTab = createDefaultTab('pane-1', {
      id: 't-default',
      activeView: 'terminal',
      shellProfileId: 'auto:pwsh',
      terminalSessionId: null,
    });
    const appTermTab = createDefaultTab('pane-1', {
      id: 't-app',
      activeView: 'terminal',
      shellProfileId: 'auto:pwsh',
      terminalSessionId: 'bg-1',
    });
    const customTermTab = createDefaultTab('pane-1', {
      id: 't-custom',
      activeView: 'terminal',
      shellProfileId: 'auto:pwsh',
      terminalSessionId: 'bg-1',
      customTitle: '내 작업 탭',
    });

    act(() => {
      root.render(
        <PaneTabBar
          paneId="pane-1"
          tabs={[defaultTermTab, appTermTab, customTermTab]}
          activeTabId={defaultTermTab.id}
          onSelectTab={() => {}}
          t={createTranslator('ko')}
        />,
      );
    });

    const labels = Array.from(host.querySelectorAll('.qt-pane-tab__label')).map(
      (el) => el.textContent,
    );
    expect(labels).toEqual(['Terminal', 'Claude Code', '내 작업 탭']);

    act(() => {
      root.unmount();
    });
  });

  it('renames a tab via double-click inline input and dispatches tab.rename on Enter', () => {
    const host = document.createElement('div');
    document.body.appendChild(host);
    hosts.push(host);
    const root = createRoot(host);

    const received: Array<{ paneId?: string; tabId?: string; title: string | null }> = [];
    const unsub = commandBus.register('tab.rename', (payload) => {
      received.push(payload);
    });

    const tab1 = createDefaultTab('pane-1', {
      id: 't-1',
      activeView: 'terminal',
      shellProfileId: 'auto:pwsh',
    });

    act(() => {
      root.render(
        <PaneTabBar
          paneId="pane-1"
          tabs={[tab1]}
          activeTabId={tab1.id}
          onSelectTab={() => {}}
          t={createTranslator('ko')}
        />,
      );
    });

    const tabEl = host.querySelector('[role="tab"]') as HTMLElement;
    act(() => {
      tabEl.dispatchEvent(new MouseEvent('dblclick', { bubbles: true }));
    });

    const input = host.querySelector('.qt-pane-tab__input') as HTMLInputElement;
    expect(input).toBeTruthy();

    act(() => {
      const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
      setter?.call(input, 'Antigravity Dev');
      input.dispatchEvent(new Event('input', { bubbles: true }));
    });

    act(() => {
      input.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
    });

    expect(received).toEqual([{ paneId: 'pane-1', tabId: 't-1', title: 'Antigravity Dev' }]);

    unsub();
    act(() => {
      root.unmount();
    });
  });
});
