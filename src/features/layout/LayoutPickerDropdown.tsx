import { useEffect, useMemo, useRef, useState } from 'react';
import { dispatchCommand } from '@/domain/commands';
import {
  computePaneRects,
  createLayoutFromTemplate,
  LAYOUT_TEMPLATE_IDS,
  type LayoutTemplateId,
} from '@/domain/layout';
import type { TranslationKey, Translator } from '@/shared/i18n';

const LAYOUT_TEMPLATE_LABEL_KEYS: Record<LayoutTemplateId, TranslationKey> = {
  single: 'layout.single',
  dual_horizontal: 'layout.dual_horizontal',
  dual_vertical: 'layout.dual_vertical',
  triple_left2_right1: 'layout.triple_left2_right1',
  triple_left1_right2: 'layout.triple_left1_right2',
  triple_top2_bottom1: 'layout.triple_top2_bottom1',
  triple_top1_bottom2: 'layout.triple_top1_bottom2',
  triple_columns: 'layout.triple_columns',
  quad_2x2: 'layout.quad_2x2',
};

interface LayoutThumbnailProps {
  templateId: LayoutTemplateId;
  width: number;
  height: number;
}

function LayoutThumbnail({ templateId, width, height }: LayoutThumbnailProps) {
  const rects = useMemo(() => {
    const node = createLayoutFromTemplate(templateId);
    return Object.entries(computePaneRects(node));
  }, [templateId]);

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
  activeTemplate: LayoutTemplateId;
  t: Translator;
}

export function LayoutPickerDropdown({ activeTemplate, t }: LayoutPickerDropdownProps) {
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

  const handleSelect = (templateId: LayoutTemplateId) => {
    setOpen(false);
    dispatchCommand('layout.applyTemplate', { template: templateId });
  };

  return (
    <div ref={rootRef} className="qt-layout-picker">
      <button
        type="button"
        className={`app-toolbar__button qt-layout-picker__trigger ${
          open ? 'app-toolbar__button--active' : ''
        }`}
        aria-haspopup="menu"
        aria-expanded={open}
        title={t('layout.pickerTitle')}
        onClick={() => setOpen((prev) => !prev)}
      >
        <LayoutThumbnail templateId={activeTemplate} width={18} height={13} />
        <span>{t(LAYOUT_TEMPLATE_LABEL_KEYS[activeTemplate])}</span>
        <span className="qt-layout-picker__caret">▾</span>
      </button>

      {open && (
        <div className="qt-layout-picker__popover" role="menu" aria-label={t('layout.pickerTitle')}>
          <div className="qt-layout-picker__title">{t('layout.pickerTitle')}</div>
          <div className="qt-layout-picker__grid">
            {LAYOUT_TEMPLATE_IDS.map((templateId) => {
              const isActive = activeTemplate === templateId;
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
                  <LayoutThumbnail templateId={templateId} width={54} height={36} />
                  <span className="qt-layout-picker__label">
                    {t(LAYOUT_TEMPLATE_LABEL_KEYS[templateId])}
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
