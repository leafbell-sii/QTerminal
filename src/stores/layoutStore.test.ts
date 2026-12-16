import { beforeEach, describe, expect, it } from 'vitest';
import { getActiveTab, useLayoutStore } from './layoutStore';

describe('stores/layoutStore', () => {
  beforeEach(() => {
    useLayoutStore.getState().resetLayout();
  });

  it('preserves custom split ratios across zoom toggle and restore', () => {
    const store = useLayoutStore.getState();
    store.setSplitRatio('split-root', 0.68);
    store.setSplitRatio('split-top', 0.35);

    store.toggleZoom('pane-2');
    expect(useLayoutStore.getState().zoomedPaneId).toBe('pane-2');
    expect(useLayoutStore.getState().focusedPaneId).toBe('pane-2');

    // Restore zoom
    useLayoutStore.getState().toggleZoom('pane-2');
    const restored = useLayoutStore.getState();
    expect(restored.zoomedPaneId).toBeNull();
    expect(restored.root.type === 'split' && restored.root.ratio).toBe(0.68);
    expect(
      restored.root.type === 'split' &&
        restored.root.first.type === 'split' &&
        restored.root.first.ratio,
    ).toBe(0.35);
  });

  it('switches templates without losing existing pane tabs and paths', () => {
    const store = useLayoutStore.getState();
    store.setTabPath('pane-1', 'D:\\Workspace');
    store.addTab('pane-1');
    store.setTabPath('pane-3', 'D:\\Logs');

    store.applyTemplate('dual_horizontal');
    expect(useLayoutStore.getState().activeTemplate).toBe('dual_horizontal');
    expect(useLayoutStore.getState().panes['pane-1']?.tabs).toHaveLength(2);

    // Switching back to triple_top2_bottom1 retains pane-3 state
    useLayoutStore.getState().applyTemplate('triple_top2_bottom1');
    expect(getActiveTab(useLayoutStore.getState().panes['pane-3'])?.path).toBe('D:\\Logs');
  });

  it('toggles explorer/terminal mode and respects keepAliveOnSwitch policy', () => {
    const store = useLayoutStore.getState();
    expect(getActiveTab(store.panes['pane-1'])?.activeView).toBe('explorer');

    // Switch explorer -> terminal
    store.togglePaneMode('pane-1');
    let tab = getActiveTab(useLayoutStore.getState().panes['pane-1']);
    expect(tab?.activeView).toBe('terminal');
    expect(tab?.terminalSessionId).not.toBeNull();

    // Switch terminal -> explorer with keepAlive=true retains terminalSessionId
    useLayoutStore.getState().togglePaneMode('pane-1');
    tab = getActiveTab(useLayoutStore.getState().panes['pane-1']);
    expect(tab?.activeView).toBe('explorer');
    expect(tab?.terminalSessionId).not.toBeNull();

    // Turn off keepAlive, switch back to terminal, then to explorer -> session cleared
    useLayoutStore.getState().toggleKeepAlive('pane-1');
    useLayoutStore.getState().togglePaneMode('pane-1');
    useLayoutStore.getState().togglePaneMode('pane-1');
    tab = getActiveTab(useLayoutStore.getState().panes['pane-1']);
    expect(tab?.activeView).toBe('explorer');
    expect(tab?.terminalSessionId).toBeNull();
  });

  it('resets last tab on close instead of removing the pane and cycles tabs cleanly', () => {
    const store = useLayoutStore.getState();
    store.setTabPath('pane-1', 'D:\\Custom');
    store.closeTab('pane-1');

    const paneAfterReset = useLayoutStore.getState().panes['pane-1'];
    expect(paneAfterReset?.tabs).toHaveLength(1);
    expect(getActiveTab(paneAfterReset)?.path).toBe('C:\\');

    store.addTab('pane-1');
    store.addTab('pane-1');
    const tabs = useLayoutStore.getState().panes['pane-1']!.tabs;
    expect(tabs).toHaveLength(3);
    expect(useLayoutStore.getState().panes['pane-1']?.activeTabId).toBe(tabs[2]?.id);

    useLayoutStore.getState().cycleTab('next', 'pane-1');
    expect(useLayoutStore.getState().panes['pane-1']?.activeTabId).toBe(tabs[0]?.id);

    useLayoutStore.getState().cycleTab('prev', 'pane-1');
    expect(useLayoutStore.getState().panes['pane-1']?.activeTabId).toBe(tabs[2]?.id);
  });

  it('dynamically splits panes horizontally/vertically, closes panes with fallback focus, and protects last pane', () => {
    const store = useLayoutStore.getState();
    store.applyTemplate('dual_horizontal');
    store.setTabPath('pane-2', 'D:\\Projects');

    const created = useLayoutStore.getState().splitPane('vertical', 'pane-2');
    expect(created).toBe('pane-5');
    expect(useLayoutStore.getState().focusedPaneId).toBe('pane-5');
    expect(getActiveTab(useLayoutStore.getState().panes['pane-5'])?.path).toBe('D:\\Projects');

    // Close the newly created pane -> focus falls back to sibling pane-2
    expect(useLayoutStore.getState().closePane('pane-5')).toBe(true);
    expect(useLayoutStore.getState().panes['pane-5']).toBeUndefined();
    expect(useLayoutStore.getState().focusedPaneId).toBe('pane-2');

    // Close pane-2 -> only pane-1 remains
    expect(useLayoutStore.getState().closePane('pane-2')).toBe(true);
    expect(useLayoutStore.getState().focusedPaneId).toBe('pane-1');

    // Closing the last remaining pane must be rejected
    expect(useLayoutStore.getState().closePane('pane-1')).toBe(false);
    expect(useLayoutStore.getState().panes['pane-1']).toBeDefined();
  });

  it('switches a pane to session_list mode while preserving its tabs for restoration', () => {
    const store = useLayoutStore.getState();
    store.setTabPath('pane-2', 'D:\\KeepMe');
    store.setPaneKind('session_list', 'pane-2');
    expect(useLayoutStore.getState().panes['pane-2']?.kind).toBe('session_list');
    expect(getActiveTab(useLayoutStore.getState().panes['pane-2'])?.path).toBe('D:\\KeepMe');

    useLayoutStore.getState().setPaneKind('normal', 'pane-2');
    expect(useLayoutStore.getState().panes['pane-2']?.kind).toBe('normal');
    expect(getActiveTab(useLayoutStore.getState().panes['pane-2'])?.path).toBe('D:\\KeepMe');
  });
});
