import { useCallback, type PointerEvent as ReactPointerEvent } from 'react';
import {
  MIN_PANE_HEIGHT_PX,
  MIN_PANE_WIDTH_PX,
  clampRatioWithMinPixels,
  type SplitDirection,
} from '@/domain/layout';

interface SplitterProps {
  splitId: string;
  direction: SplitDirection;
  containerRef: React.RefObject<HTMLDivElement | null>;
  onResize: (splitId: string, ratio: number) => void;
  onReset: (splitId: string) => void;
}

export function Splitter({
  splitId,
  direction,
  containerRef,
  onResize,
  onReset,
}: SplitterProps) {
  const handlePointerDown = useCallback(
    (event: ReactPointerEvent<HTMLDivElement>) => {
      if (event.button !== 0) return;
      const container = containerRef.current;
      if (!container) return;

      event.preventDefault();
      const target = event.currentTarget;
      target.setPointerCapture?.(event.pointerId);

      const rect = container.getBoundingClientRect();
      const isHorizontal = direction === 'horizontal';
      const totalSize = isHorizontal ? rect.width : rect.height;
      const minSize = isHorizontal ? MIN_PANE_WIDTH_PX : MIN_PANE_HEIGHT_PX;

      const updateFromClientPos = (clientX: number, clientY: number) => {
        if (totalSize <= 0) return;
        const offset = isHorizontal ? clientX - rect.left : clientY - rect.top;
        const rawRatio = offset / totalSize;
        const clamped = clampRatioWithMinPixels(rawRatio, totalSize, minSize);
        onResize(splitId, clamped);
      };

      const handlePointerMove = (moveEvent: PointerEvent) => {
        updateFromClientPos(moveEvent.clientX, moveEvent.clientY);
      };

      const handlePointerUp = () => {
        window.removeEventListener('pointermove', handlePointerMove);
        window.removeEventListener('pointerup', handlePointerUp);
        window.removeEventListener('pointercancel', handlePointerUp);
      };

      window.addEventListener('pointermove', handlePointerMove);
      window.addEventListener('pointerup', handlePointerUp);
      window.addEventListener('pointercancel', handlePointerUp);
    },
    [containerRef, direction, onResize, splitId],
  );

  const handleDoubleClick = useCallback(() => {
    onReset(splitId);
  }, [onReset, splitId]);

  return (
    <div
      role="separator"
      aria-orientation={direction === 'horizontal' ? 'vertical' : 'horizontal'}
      className={`qt-splitter qt-splitter--${direction}`}
      onPointerDown={handlePointerDown}
      onDoubleClick={handleDoubleClick}
    >
      <div className="qt-splitter__line" />
    </div>
  );
}
