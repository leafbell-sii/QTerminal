import type { PaneTab } from './types';

export const DEFAULT_TERMINAL_TAB_LABEL = 'Terminal';

export function extractLeafFolderLabel(path: string): string {
  const normalized = path.replace(/[\\/]+$/, '');
  if (!normalized || normalized.endsWith(':')) {
    return `${normalized || 'C:'}\\`;
  }
  const parts = normalized.split(/[\\/]/);
  return parts[parts.length - 1] || path;
}

/**
 * Resolves the visible label for a pane tab:
 * 1. User-assigned `customTitle` always takes highest priority (across Explorer/Terminal & running apps).
 * 2. In Terminal view, uses the live detected running app/OSC title, falling back to `"Terminal"`.
 * 3. In Explorer view, uses the current directory leaf name.
 */
export function resolvePaneTabLabel(
  tab: Pick<PaneTab, 'activeView' | 'path' | 'customTitle'>,
  sessionTitle?: string | null,
): string {
  const custom = tab.customTitle?.trim();
  if (custom) {
    return custom;
  }
  if (tab.activeView === 'terminal') {
    const dynamicTitle = sessionTitle?.trim();
    return dynamicTitle || DEFAULT_TERMINAL_TAB_LABEL;
  }
  return extractLeafFolderLabel(tab.path);
}

export function resolvePaneTabTooltip(
  tab: Pick<PaneTab, 'activeView' | 'path' | 'customTitle'>,
  sessionTitle?: string | null,
  shellName?: string | null,
): string {
  const label = resolvePaneTabLabel(tab, sessionTitle);
  if (tab.activeView === 'terminal') {
    const parts = [label];
    if (shellName && shellName !== label) {
      parts.push(shellName);
    }
    if (tab.path) {
      parts.push(tab.path);
    }
    return parts.join(' · ');
  }
  return tab.customTitle?.trim() ? `${label} · ${tab.path}` : tab.path;
}
