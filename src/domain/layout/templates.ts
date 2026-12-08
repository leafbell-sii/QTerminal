import type { LayoutNode, LayoutTemplateId } from './types';

export const LAYOUT_TEMPLATE_IDS: readonly LayoutTemplateId[] = [
  'single',
  'dual_horizontal',
  'dual_vertical',
  'triple_left2_right1',
  'triple_left1_right2',
  'triple_top2_bottom1',
  'triple_top1_bottom2',
  'triple_columns',
  'quad_2x2',
];

export function createLayoutFromTemplate(template: LayoutTemplateId): LayoutNode {
  switch (template) {
    case 'single':
      return { type: 'leaf', paneId: 'pane-1' };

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

    case 'triple_left2_right1':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'horizontal',
        ratio: 0.5,
        first: {
          type: 'split',
          id: 'split-left',
          direction: 'vertical',
          ratio: 0.5,
          first: { type: 'leaf', paneId: 'pane-1' },
          second: { type: 'leaf', paneId: 'pane-3' },
        },
        second: { type: 'leaf', paneId: 'pane-2' },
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

    case 'triple_top1_bottom2':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'vertical',
        ratio: 0.4,
        first: { type: 'leaf', paneId: 'pane-1' },
        second: {
          type: 'split',
          id: 'split-bottom',
          direction: 'horizontal',
          ratio: 0.5,
          first: { type: 'leaf', paneId: 'pane-2' },
          second: { type: 'leaf', paneId: 'pane-3' },
        },
      };

    case 'triple_columns':
      return {
        type: 'split',
        id: 'split-root',
        direction: 'horizontal',
        ratio: 0.3333,
        first: { type: 'leaf', paneId: 'pane-1' },
        second: {
          type: 'split',
          id: 'split-right',
          direction: 'horizontal',
          ratio: 0.5,
          first: { type: 'leaf', paneId: 'pane-2' },
          second: { type: 'leaf', paneId: 'pane-3' },
        },
      };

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
  }
}
