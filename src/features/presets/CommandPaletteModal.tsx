import { useEffect, useMemo, useRef, useState } from 'react';
import { dispatchCommand } from '@/domain/commands';
import { LAYOUT_TEMPLATE_IDS, type LayoutTemplateId } from '@/domain/layout';
import type { Translator, TranslationKey } from '@/shared/i18n';
import { usePresetStore } from '@/stores/presetStore';
import { useSettingsStore } from '@/stores/settingsStore';
import { useUiStore } from '@/stores/uiStore';
import './presets.css';

interface CommandPaletteModalProps {
  t: Translator;
  onApplyPreset: (id: string) => void;
  onEditPreset: (id: string) => void;
  onDeletePreset: (id: string) => void;
  onSaveNewPreset: () => void;
}

interface PaletteItem {
  id: string;
  section: 'presets' | 'actions' | 'layouts';
  label: string;
  subtitle?: string;
  presetId?: string;
  onRun: () => void;
}

const TEMPLATE_KEYS: Record<LayoutTemplateId, TranslationKey> = {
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

export function CommandPaletteModal({
  t,
  onApplyPreset,
  onEditPreset,
  onDeletePreset,
  onSaveNewPreset,
}: CommandPaletteModalProps) {
  const activeModal = useUiStore((s) => s.activeModal);
  const closeModal = useUiStore((s) => s.closeModal);
  const openModal = useUiStore((s) => s.openModal);
  const presets = usePresetStore((s) => s.presets);
  const activePresetId = usePresetStore((s) => s.activePresetId);
  const toggleTheme = useSettingsStore((s) => s.toggleTheme);
  const toggleLocale = useSettingsStore((s) => s.toggleLocale);

  const [query, setQuery] = useState('');
  const [selectedIdx, setSelectedIdx] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (activeModal === 'command_palette') {
      setQuery('');
      setSelectedIdx(0);
      setTimeout(() => inputRef.current?.focus(), 0);
    }
  }, [activeModal]);

  const items = useMemo<PaletteItem[]>(() => {
    const presetItems: PaletteItem[] = presets.map((p) => ({
      id: `preset:${p.id}`,
      section: 'presets',
      label: p.id === activePresetId ? `● ${p.name}` : p.name,
      subtitle: p.description || `${p.paneCount} panes · ${p.externalAppCount} apps`,
      presetId: p.id,
      onRun: () => {
        closeModal();
        onApplyPreset(p.id);
      },
    }));

    const actionItems: PaletteItem[] = [
      {
        id: 'action:savePreset',
        section: 'actions',
        label: t('palette.actionSavePreset'),
        onRun: () => {
          closeModal();
          onSaveNewPreset();
        },
      },
      {
        id: 'action:settings',
        section: 'actions',
        label: t('palette.actionOpenSettings'),
        onRun: () => openModal('settings'),
      },
      {
        id: 'action:broadcast',
        section: 'actions',
        label: t('palette.actionToggleBroadcast'),
        subtitle: 'Ctrl+Shift+B',
        onRun: () => {
          closeModal();
          dispatchCommand('terminal.toggleBroadcast');
        },
      },
      {
        id: 'action:theme',
        section: 'actions',
        label: t('palette.actionToggleTheme'),
        onRun: () => {
          closeModal();
          toggleTheme();
        },
      },
      {
        id: 'action:locale',
        section: 'actions',
        label: t('palette.actionToggleLocale'),
        onRun: () => {
          closeModal();
          toggleLocale();
        },
      },
    ];

    const layoutItems: PaletteItem[] = LAYOUT_TEMPLATE_IDS.map((tpl) => ({
      id: `layout:${tpl}`,
      section: 'layouts',
      label: t(TEMPLATE_KEYS[tpl]),
      onRun: () => {
        closeModal();
        dispatchCommand('layout.applyTemplate', { template: tpl });
      },
    }));

    const all = [...presetItems, ...actionItems, ...layoutItems];
    const q = query.trim().toLowerCase();
    if (!q) return all;
    return all.filter(
      (item) =>
        item.label.toLowerCase().includes(q) || (item.subtitle?.toLowerCase().includes(q) ?? false),
    );
  }, [
    activePresetId,
    closeModal,
    onApplyPreset,
    onSaveNewPreset,
    openModal,
    presets,
    query,
    t,
    toggleLocale,
    toggleTheme,
  ]);

  if (activeModal !== 'command_palette') {
    return null;
  }

  const clampedIdx = Math.min(selectedIdx, Math.max(0, items.length - 1));

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIdx((idx) => (items.length === 0 ? 0 : (idx + 1) % items.length));
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIdx((idx) => (items.length === 0 ? 0 : (idx - 1 + items.length) % items.length));
    } else if (e.key === 'Enter') {
      e.preventDefault();
      items[clampedIdx]?.onRun();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeModal();
    }
  };

  return (
    <div className="qt-modal-backdrop" onMouseDown={closeModal}>
      <div
        className="qt-palette"
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <input
          ref={inputRef}
          type="text"
          className="qt-palette__input"
          value={query}
          placeholder={t('palette.placeholder')}
          onChange={(e) => {
            setQuery(e.target.value);
            setSelectedIdx(0);
          }}
          onKeyDown={handleKeyDown}
        />
        <div className="qt-palette__list">
          {items.length === 0 ? (
            <div className="qt-palette__empty">{t('palette.noResults')}</div>
          ) : (
            items.map((item, idx) => (
              <div
                key={item.id}
                className={`qt-palette__item ${
                  idx === clampedIdx ? 'qt-palette__item--active' : ''
                }`}
                onMouseEnter={() => setSelectedIdx(idx)}
                onClick={item.onRun}
              >
                <div className="qt-palette__item-main">
                  <span className="qt-palette__item-label">{item.label}</span>
                  {item.subtitle && (
                    <span className="qt-palette__item-sub">{item.subtitle}</span>
                  )}
                </div>
                {item.presetId && (
                  <div
                    className="qt-palette__item-actions"
                    onClick={(e) => e.stopPropagation()}
                  >
                    <button
                      type="button"
                      className="qt-btn qt-btn--xs"
                      onClick={() => onEditPreset(item.presetId!)}
                    >
                      {t('palette.editPreset')}
                    </button>
                    <button
                      type="button"
                      className="qt-btn qt-btn--xs qt-btn--danger"
                      onClick={() => onDeletePreset(item.presetId!)}
                    >
                      {t('palette.deletePreset')}
                    </button>
                  </div>
                )}
              </div>
            ))
          )}
        </div>
      </div>
    </div>
  );
}
