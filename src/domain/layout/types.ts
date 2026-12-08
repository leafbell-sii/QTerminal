export type PaneId = string;
export type TabId = string;

export type PaneViewMode = 'explorer' | 'terminal';

export type SplitDirection = 'horizontal' | 'vertical';

export type FocusDirection = 'up' | 'down' | 'left' | 'right';

export type LayoutTemplateId =
  | 'single'
  | 'dual_horizontal'
  | 'dual_vertical'
  | 'triple_left2_right1'
  | 'triple_left1_right2'
  | 'triple_top2_bottom1'
  | 'triple_top1_bottom2'
  | 'triple_columns'
  | 'quad_2x2';

export type LayoutNode =
  | {
      type: 'leaf';
      paneId: PaneId;
    }
  | {
      type: 'split';
      id: string;
      direction: SplitDirection;
      /** Ratio of the first child, clamped to [0.15, 0.85]. */
      ratio: number;
      first: LayoutNode;
      second: LayoutNode;
    };

export interface NormalizedRect {
  x: number;
  y: number;
  width: number;
  height: number;
}

export interface PaneTab {
  id: TabId;
  activeView: PaneViewMode;
  path: string;
  history: string[];
  historyIndex: number;
  terminalSessionId: string | null;
  shellProfileId: string;
  elevated: boolean;
  syncLocked: boolean;
  keepAliveOnSwitch: boolean;
  pendingSyncPath: string | null;
  startupCommand?: string | null;
  startupCommandWaitForPrompt?: boolean;
}

export interface PaneState {
  id: PaneId;
  tabs: PaneTab[];
  activeTabId: TabId;
}

export const MIN_SPLIT_RATIO = 0.15;
export const MAX_SPLIT_RATIO = 0.85;
export const DEFAULT_SPLIT_RATIO = 0.5;

export const MIN_PANE_WIDTH_PX = 180;
export const MIN_PANE_HEIGHT_PX = 120;
