import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { registerCoreCommands } from '@/app/commandRegistry';
import { collectPaneIds } from '@/domain/layout';
import { LayoutPickerDropdown, PaneContainer } from '@/features/layout';
import { createTranslator } from '@/shared/i18n';
import { getActiveTab, useLayoutStore } from '@/stores/layoutStore';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('LayoutPickerDropdown, PaneContextMenu, and PaneHeader terminal kill', () => {
  let host: HTMLDivElement;
  let unregister: (() => void) | null = null;
  let terminatedSessions: string[] = [];

  beforeEach(() => {
    terminatedSessions = [];
    useLayoutStore.getState().resetLayout();
    host = document.createElement('div');
    document.body.appendChild(host);
    unregister = registerCoreCommands({
      onTerminateSession: (id) => terminatedSessions.push(id),
    });
  });

  afterEach(() => {
    unregister?.();
    unregister = null;
    host.remove();
    vi.restoreAllMocks();
  });

  it('shows only the 3 primary layout templates and displays Custom label after dynamic split', async () => {
    const t = createTranslator('ko');
    const root = createRoot(host);

    const renderPicker = () =>
      root.render(<LayoutPickerDropdown root={useLayoutStore.getState().root} t={t} />);

    await act(async () => {
      renderPicker();
    });

    const trigger = host.querySelector<HTMLButtonElement>('.qt-layout-picker__trigger')!;
    await act(async () => {
      trigger.click();
    });

    const cards = host.querySelectorAll('.qt-layout-picker__card');
    expect(cards).toHaveLength(3);

    await act(async () => {
      useLayoutStore.getState().splitPane('horizontal', 'pane-1');
      renderPicker();
    });
    expect(host.querySelector('.qt-layout-picker__trigger-label')?.textContent).toContain('5');

    act(() => {
      root.unmount();
    });
  });

  it('kills active terminal from PaneHeader button and closes pane via top context menu immediately', async () => {
    const t = createTranslator('ko');
    const root = createRoot(host);

    const p1Tab = getActiveTab(useLayoutStore.getState().panes['pane-1'])!;
    useLayoutStore.getState().togglePaneMode('pane-1');
    useLayoutStore.getState().setTabTerminalSession('pane-1', p1Tab.id, 'sess-live-1');

    await act(async () => {
      root.render(<PaneContainer paneId="pane-1" paneIndex={1} canClosePane t={t} />);
    });

    const killBtn = host.querySelector<HTMLButtonElement>('.qt-icon-btn--danger')!;
    expect(killBtn).not.toBeNull();
    await act(async () => {
      killBtn.click();
    });
    expect(terminatedSessions).toEqual(['sess-live-1']);
    expect(getActiveTab(useLayoutStore.getState().panes['pane-1'])?.activeView).toBe('explorer');

    await act(async () => {
      useLayoutStore.getState().setTabTerminalSession('pane-1', p1Tab.id, 'sess-live-2');
    });

    const header = host.querySelector<HTMLDivElement>('.qt-pane-header')!;
    await act(async () => {
      header.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, clientX: 50, clientY: 50 }));
    });

    const menuItems = Array.from(host.querySelectorAll<HTMLButtonElement>('.qt-pane-menu__item'));
    const closeItem = menuItems[menuItems.length - 1]!;
    await act(async () => {
      closeItem.click();
    });

    expect(terminatedSessions).toEqual(['sess-live-1', 'sess-live-2']);
    expect(collectPaneIds(useLayoutStore.getState().root)).toHaveLength(3);

    act(() => {
      root.unmount();
    });
  });
});
