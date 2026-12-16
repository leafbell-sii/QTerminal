import { useEffect, useMemo, useRef, useState } from 'react';
import { dispatchCommand } from '@/domain/commands';
import {
  collectPaneIds,
  computePaneRects,
  createLayoutFromTemplate,
  PRIMARY_LAYOUT_TEMPLATES,
  resolveToolbarTemplate,
  type LayoutNode,
  type LayoutTemplateId,
} from '@/domain/layout';
import type { TranslationKey, Translator } from '@/shared/i18n';

const PRIMARY_TEMPLATE_LABEL_KEYS: Partial<Record<LayoutTemplateId, TranslationKey>> = {
  quad_2x2: 'layout.quad_2x2',
  dual_horizontal: 'layout.dual_horizontal',
  triple_columns: 'layout.triple_columns',
};

interface LayoutThumbnailProps {
  node: LayoutNode;
  width: number;
  height: number;
}

function LayoutThumbnail({ node, width, height }: LayoutThumbnailProps) {
  const rects = useMemo(() => Object.entries(computePaneRects(node)), [node]);

  const gap = 1.6;
  return (
    <svg
      className="qt-layout-thumb"
      width={width}
      height={height}
      viewBox={`0 0 ${width} ${height}`}
      aria-hidden="true"
    >
      {rects.map(([paneId, rect]) => {
        const x = rect.x * width + gap / 2;
        const y = rect.y * height + gap / 2;
        const w = Math.max(2, rect.width * width - gap);
        const h = Math.max(2, rect.height * height - gap);
        return (
          <rect
            key={paneId}
            className="qt-layout-thumb__cell"
            x={x}
            y={y}
            width={w}
            height={h}
            rx={1.5}
          />
        );
      })}
    </svg>
  );
}

interface LayoutPickerDropdownProps {
  root: LayoutNode;
  t: Translator;
}

export function LayoutPickerDropdown({ root, t }: LayoutPickerDropdownProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: PointerEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        setOpen(false);
      }
    };
    window.addEventListener('pointerdown', onPointerDown);
    window.addEventListener('keydown', onKeyDown, { capture: true });
    return () => {
      window.removeEventListener('pointerdown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown, { capture: true });
    };
  }, [open]);

  const activePrimary = useMemo(() => resolveToolbarTemplate(root), [root]);
  const paneCount = useMemo(() => collectPaneIds(root).length, [root]);
  const templateNodes = useMemo(
    () =>
      PRIMARY_LAYOUT_TEMPLATES.map((templateId) => ({
        templateId,
        node: createLayoutFromTemplate(templateId),
      })),
    [],
  );

  const triggerLabel =
    activePrimary === 'custom'
      ? t('layout.custom', { count: paneCount })
      : t(PRIMARY_TEMPLATE_LABEL_KEYS[activePrimary] ?? 'layout.quad_2x2');

  const handleSelect = (templateId: LayoutTemplateId) => {
    setOpen(false);
    dispatchCommand('layout.applyTemplate', { template: templateId });
  };

  return (
    <div ref={rootRef} className="qt-layout-picker">
      <button
        type="button"
        className={`qt-titlebar-picker-btn qt-layout-picker__trigger ${
          open ? 'qt-titlebar-picker-btn--active' : ''
        }`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('layout.pickerTitle')}
        onMouseDown={(e) => e.preventDefault()}
        onClick={() => setOpen((prev) => !prev)}
      >
        <LayoutThumbnail node={root} width={18} height={13} />
        <span className="qt-layout-picker__trigger-label">{triggerLabel}</span>
        <span className="qt-layout-picker__caret">▾</span>
      </button>

      {open && (
        <div
          className="qt-layout-picker__popover qt-layout-picker__popover--compact"
          role="menu"
          aria-label={t('layout.pickerTitle')}
        >
          <div className="qt-layout-picker__header">
            <span className="qt-layout-picker__title">{t('layout.pickerTitle')}</span>
          </div>

          <div className="qt-layout-picker__grid qt-layout-picker__grid--three">
            {templateNodes.map(({ templateId, node }) => {
              const isActive = activePrimary === templateId;
              return (
                <button
                  key={templateId}
                  type="button"
                  role="menuitemradio"
                  aria-checked={isActive}
                  className={`qt-layout-picker__card ${
                    isActive ? 'qt-layout-picker__card--active' : ''
                  }`}
                  onClick={() => handleSelect(templateId)}
                >
                  <LayoutThumbnail node={node} width={56} height={36} />
                  <span className="qt-layout-picker__label">
                    {t(PRIMARY_TEMPLATE_LABEL_KEYS[templateId] ?? 'layout.quad_2x2')}
                  </span>
                </button>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
}
