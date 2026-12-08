import type { Translator } from '@/shared/i18n';
import { useUiStore } from '@/stores/uiStore';

interface DragGhostOverlayProps {
  t: Translator;
}

export function DragGhostOverlay({ t }: DragGhostOverlayProps) {
  const drag = useUiStore((s) => s.activeFileDrag);
  if (!drag || drag.outboundStarted) return null;

  const extraCount = drag.paths.length - 1;
  const label =
    extraCount > 0
      ? t('drag.multiLabel', { name: drag.primaryLabel, count: extraCount })
      : drag.primaryLabel;

  const opText =
    drag.operation === 'move'
      ? t('drag.opMove')
      : drag.operation === 'copy'
        ? t('drag.opCopy')
        : drag.operation === 'insert_path'
          ? t('drag.opInsertPath')
          : t('drag.opInvalid');

  return (
    <div
      className={`qt-drag-ghost qt-drag-ghost--${drag.operation}`}
      style={{
        left: `${Math.min(drag.cursorX + 14, window.innerWidth - 220)}px`,
        top: `${Math.min(drag.cursorY + 14, window.innerHeight - 54)}px`,
      }}
      aria-hidden="true"
    >
      <div className="qt-drag-ghost__top">
        <span className="qt-drag-ghost__badge">{opText}</span>
        <span className="qt-drag-ghost__name">{label}</span>
      </div>
      <div className="qt-drag-ghost__hint">{t('drag.modifierHint')}</div>
    </div>
  );
}
