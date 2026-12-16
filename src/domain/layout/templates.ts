import type { LayoutNode, LayoutTemplateGroup, LayoutTemplateId } from './types';

export const PRIMARY_LAYOUT_TEMPLATES: readonly LayoutTemplateId[] = [
  'quad_2x2',
  'dual_horizontal',
  'triple_columns',
];

export const LAYOUT_TEMPLATE_GROUPS: readonly LayoutTemplateGroup[] = [
  {
    paneCount: 1,
    templates: ['single'],
  },
  {
    paneCount: 2,
    templates: ['dual_horizontal', 'dual_vertical'],
  },
  {
    paneCount: 3,
    templates: [
      'triple_columns',
      'triple_rows',
      'triple_left2_right1',
      'triple_left1_right2',
      'triple_top2_bottom1',
      'triple_top1_bottom2',
    ],
  },
  {
    paneCount: 4,
    templates: [
      'quad_2x2',
      'quad_columns',
      'quad_rows',
      'quad_left1_right3_rows',
      'quad_left3_rows_right1',
      'quad_top1_bottom3_cols',
      'quad_top3_cols_bottom1',
      'quad_cols3_left_split',
      'quad_cols3_mid_split',
      'quad_cols3_right_split',
      'quad_rows3_top_split',
      'quad_rows3_mid_split',
      'quad_rows3_bottom_split',
    ],
  },
];

export const LAYOUT_TEMPLATE_IDS: readonly LayoutTemplateId[] = LAYOUT_TEMPLATE_GROUPS.flatMap(
  (group) => group.templates,
);

function leaf(paneId: string): LayoutNode {
  return { type: 'leaf', paneId };
}

function hSplit(id: string, ratio: number, first: LayoutNode, second: LayoutNode): LayoutNode {
  return { type: 'split', id, direction: 'horizontal', ratio, first, second };
}

function vSplit(id: string, ratio: number, first: LayoutNode, second: LayoutNode): LayoutNode {
  return { type: 'split', id, direction: 'vertical', ratio, first, second };
}

export function createLayoutFromTemplate(template: LayoutTemplateId): LayoutNode {
  switch (template) {
    // 1-pane
    case 'single':
      return leaf('pane-1');

    // 2-pane (all 2 guillotine cases)
    case 'dual_horizontal':
      return hSplit('split-root', 0.5, leaf('pane-1'), leaf('pane-2'));

    case 'dual_vertical':
      return vSplit('split-root', 0.5, leaf('pane-1'), leaf('pane-2'));

    // 3-pane (all 6 guillotine cases)
    case 'triple_columns':
      return hSplit('split-root', 0.3333, leaf('pane-1'), hSplit('split-right', 0.5, leaf('pane-2'), leaf('pane-3')));

    case 'triple_rows':
      return vSplit('split-root', 0.3333, leaf('pane-1'), vSplit('split-bottom', 0.5, leaf('pane-2'), leaf('pane-3')));

    case 'triple_left2_right1':
      return hSplit('split-root', 0.5, vSplit('split-left', 0.5, leaf('pane-1'), leaf('pane-3')), leaf('pane-2'));

    case 'triple_left1_right2':
      return hSplit('split-root', 0.5, leaf('pane-1'), vSplit('split-right', 0.5, leaf('pane-2'), leaf('pane-3')));

    case 'triple_top2_bottom1':
      return vSplit('split-root', 0.6, hSplit('split-top', 0.5, leaf('pane-1'), leaf('pane-2')), leaf('pane-3'));

    case 'triple_top1_bottom2':
      return vSplit('split-root', 0.4, leaf('pane-1'), hSplit('split-bottom', 0.5, leaf('pane-2'), leaf('pane-3')));

    // 4-pane: uniform (3)
    case 'quad_2x2':
      return vSplit(
        'split-root',
        0.5,
        hSplit('split-top', 0.5, leaf('pane-1'), leaf('pane-2')),
        hSplit('split-bottom', 0.5, leaf('pane-3'), leaf('pane-4')),
      );

    case 'quad_columns':
      return hSplit(
        'split-root',
        0.5,
        hSplit('split-left', 0.5, leaf('pane-1'), leaf('pane-2')),
        hSplit('split-right', 0.5, leaf('pane-3'), leaf('pane-4')),
      );

    case 'quad_rows':
      return vSplit(
        'split-root',
        0.5,
        vSplit('split-top', 0.5, leaf('pane-1'), leaf('pane-2')),
        vSplit('split-bottom', 0.5, leaf('pane-3'), leaf('pane-4')),
      );

    // 4-pane: 1 main + 3 strip (4)
    case 'quad_left1_right3_rows':
      return hSplit(
        'split-root',
        0.5,
        leaf('pane-1'),
        vSplit('split-right', 0.3333, leaf('pane-2'), vSplit('split-right-bottom', 0.5, leaf('pane-3'), leaf('pane-4'))),
      );

    case 'quad_left3_rows_right1':
      return hSplit(
        'split-root',
        0.5,
        vSplit('split-left', 0.3333, leaf('pane-1'), vSplit('split-left-bottom', 0.5, leaf('pane-2'), leaf('pane-3'))),
        leaf('pane-4'),
      );

    case 'quad_top1_bottom3_cols':
      return vSplit(
        'split-root',
        0.5,
        leaf('pane-1'),
        hSplit('split-bottom', 0.3333, leaf('pane-2'), hSplit('split-bottom-right', 0.5, leaf('pane-3'), leaf('pane-4'))),
      );

    case 'quad_top3_cols_bottom1':
      return vSplit(
        'split-root',
        0.5,
        hSplit('split-top', 0.3333, leaf('pane-1'), hSplit('split-top-right', 0.5, leaf('pane-2'), leaf('pane-3'))),
        leaf('pane-4'),
      );

    // 4-pane: 3 columns with one column split vertically (3)
    case 'quad_cols3_left_split':
      return hSplit(
        'split-root',
        0.3333,
        vSplit('split-left', 0.5, leaf('pane-1'), leaf('pane-4')),
        hSplit('split-right', 0.5, leaf('pane-2'), leaf('pane-3')),
      );

    case 'quad_cols3_mid_split':
      return hSplit(
        'split-root',
        0.3333,
        leaf('pane-1'),
        hSplit('split-right', 0.5, vSplit('split-mid', 0.5, leaf('pane-2'), leaf('pane-4')), leaf('pane-3')),
      );

    case 'quad_cols3_right_split':
      return hSplit(
        'split-root',
        0.3333,
        leaf('pane-1'),
        hSplit('split-right', 0.5, leaf('pane-2'), vSplit('split-far-right', 0.5, leaf('pane-3'), leaf('pane-4'))),
      );

    // 4-pane: 3 rows with one row split horizontally (3)
    case 'quad_rows3_top_split':
      return vSplit(
        'split-root',
        0.3333,
        hSplit('split-top', 0.5, leaf('pane-1'), leaf('pane-2')),
        vSplit('split-bottom', 0.5, leaf('pane-3'), leaf('pane-4')),
      );

    case 'quad_rows3_mid_split':
      return vSplit(
        'split-root',
        0.3333,
        leaf('pane-1'),
        vSplit('split-bottom', 0.5, hSplit('split-mid', 0.5, leaf('pane-2'), leaf('pane-3')), leaf('pane-4')),
      );

    case 'quad_rows3_bottom_split':
      return vSplit(
        'split-root',
        0.3333,
        leaf('pane-1'),
        vSplit('split-bottom', 0.5, leaf('pane-2'), hSplit('split-far-bottom', 0.5, leaf('pane-3'), leaf('pane-4'))),
      );
  }
}

function topologySignature(node: LayoutNode): string {
  if (node.type === 'leaf') {
    return 'L';
  }
  const dir = node.direction === 'horizontal' ? 'H' : 'V';
  return `${dir}(${topologySignature(node.first)},${topologySignature(node.second)})`;
}

const TEMPLATE_SIGNATURE_MAP: ReadonlyMap<string, LayoutTemplateId> = new Map<
  string,
  LayoutTemplateId
>([
  ...LAYOUT_TEMPLATE_IDS.map((id): [string, LayoutTemplateId] => [
    topologySignature(createLayoutFromTemplate(id)),
    id,
  ]),
  // Equivalent binary-tree associations for strips and 2x2 grids
  ['H(H(L,L),L)', 'triple_columns'],
  ['V(V(L,L),L)', 'triple_rows'],
  ['H(V(L,L),V(L,L))', 'quad_2x2'],
  ['H(L,H(L,H(L,L)))', 'quad_columns'],
  ['H(H(H(L,L),L),L)', 'quad_columns'],
  ['V(L,V(L,V(L,L)))', 'quad_rows'],
  ['V(V(V(L,L),L),L)', 'quad_rows'],
]);

function countLeaves(node: LayoutNode): number {
  return node.type === 'leaf' ? 1 : countLeaves(node.first) + countLeaves(node.second);
}

/**
 * Infers the closest matching LayoutTemplateId from a restored LayoutNode tree.
 */
export function inferTemplateFromLayout(root: LayoutNode): LayoutTemplateId {
  const matched = TEMPLATE_SIGNATURE_MAP.get(topologySignature(root));
  if (matched) {
    return matched;
  }
  const leaves = countLeaves(root);
  if (leaves <= 1) return 'single';
  if (leaves === 2) return 'dual_horizontal';
  if (leaves === 3) return 'triple_columns';
  return 'quad_2x2';
}

const PRIMARY_TEMPLATE_SET: ReadonlySet<LayoutTemplateId> = new Set(PRIMARY_LAYOUT_TEMPLATES);

/**
 * Returns one of the 3 primary templates if the tree's exact topology matches it,
 * or `'custom'` when the user has dynamically split/closed panes into another shape.
 */
export function resolveToolbarTemplate(root: LayoutNode): LayoutTemplateId | 'custom' {
  const matched = TEMPLATE_SIGNATURE_MAP.get(topologySignature(root));
  if (matched && PRIMARY_TEMPLATE_SET.has(matched)) {
    return matched;
  }
  return 'custom';
}
