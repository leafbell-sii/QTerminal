import type { LayoutNode, LayoutTemplateId } from './types';

export const LAYOUT_TEMPLATE_IDS: readonly LayoutTemplateId[] = [
  'quad_2x2',
  'dual_horizontal',
  'dual_vertical',
  'triple_top2_bottom1',
  'triple_left1_right2',
];

export function createLayoutFromTemplate(template: LayoutTemplateId): LayoutNode {
  switch (template) {
    case 'quad_2x2':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'vertical',
        ratio: 0.5,
        first: {
          type: 'split',
          id: 'split-top',
          direction: 'horizontal',
          ratio: 0.5,
          first: { type: 'leaf', paneId: 'pane-1' },
          second: { type: 'leaf', paneId: 'pane-2' },
        },
        second: {
          type: 'split',
          id: 'split-bottom',
          direction: 'horizontal',
          ratio: 0.5,
          first: { type: 'leaf', paneId: 'pane-3' },
          second: { type: 'leaf', paneId: 'pane-4' },
        },
      };

    case 'dual_horizontal':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'horizontal',
        ratio: 0.5,
        first: { type: 'leaf', paneId: 'pane-1' },
        second: { type: 'leaf', paneId: 'pane-2' },
      };

    case 'dual_vertical':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'vertical',
        ratio: 0.5,
        first: { type: 'leaf', paneId: 'pane-1' },
        second: { type: 'leaf', paneId: 'pane-2' },
      };

    case 'triple_top2_bottom1':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'vertical',
        ratio: 0.6,
        first: {
          type: 'split',
          id: 'split-top',
          direction: 'horizontal',
          ratio: 0.5,
          first: { type: 'leaf', paneId: 'pane-1' },
          second: { type: 'leaf', paneId: 'pane-2' },
        },
        second: { type: 'leaf', paneId: 'pane-3' },
      };

    case 'triple_left1_right2':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'horizontal',
        ratio: 0.5,
        first: { type: 'leaf', paneId: 'pane-1' },
        second: {
          type: 'split',
          id: 'split-right',
          direction: 'vertical',
          ratio: 0.5,
          first: { type: 'leaf', paneId: 'pane-2' },
          second: { type: 'leaf', paneId: 'pane-3' },
        },
      };
  }
}
