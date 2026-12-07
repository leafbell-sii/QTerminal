import { collectStartupCommands } from '@/domain/presets';
import type { Translator } from '@/shared/i18n';
import { usePresetStore } from '@/stores/presetStore';
import { useUiStore } from '@/stores/uiStore';
import type { Preset } from '@/contracts/generated';
import './presets.css';

interface UntrustedStartupModalProps {
  t: Translator;
  onConfirm: (preset: Preset, options: { runStartupCommands: boolean; markTrusted: boolean }) => void;
}

export function UntrustedStartupModal({ t, onConfirm }: UntrustedStartupModalProps) {
  const activeModal = useUiStore((s) => s.activeModal);
  const closeModal = useUiStore((s) => s.closeModal);
  const preset = usePresetStore((s) => s.pendingUntrustedPreset);
  const setPending = usePresetStore((s) => s.setPendingUntrustedPreset);

  if (activeModal !== 'untrusted_startup' || !preset) {
    return null;
  }

  const commands = collectStartupCommands(preset);

  const finish = (runStartupCommands: boolean, markTrusted: boolean) => {
    setPending(null);
    closeModal();
    onConfirm(preset, { runStartupCommands, markTrusted });
  };

  return (
    <div className="qt-modal-backdrop" onMouseDown={() => finish(false, false)}>
      <div
        className="qt-modal qt-modal--sm"
        role="dialog"
        aria-modal="true"
        onMouseDown={(e) => e.stopPropagation()}
      >
        <div className="qt-modal__header">
          <h3>{t('preset.untrustedTitle')}</h3>
          <button type="button" className="qt-btn qt-btn--xs" onClick={closeModal}>
            ✕
          </button>
        </div>
        <div className="qt-modal__body">
          <p className="qt-modal__desc">{t('preset.untrustedDesc')}</p>
          <ul className="qt-cmd-preview-list">
            {commands.map((item) => (
              <li key={`${item.paneId}-${item.tabId}`} className="qt-cmd-preview-item">
                <span className="qt-cmd-preview-pane">{item.paneId}</span>
                <code>{item.command}</code>
              </li>
            ))}
          </ul>
        </div>
        <div className="qt-modal__footer">
          <button type="button" className="qt-btn" onClick={() => finish(false, false)}>
            {t('preset.untrustedSkip')}
          </button>
          <button type="button" className="qt-btn" onClick={() => finish(true, false)}>
            {t('preset.untrustedRunOnce')}
          </button>
          <button
            type="button"
            className="qt-btn qt-btn--primary"
            onClick={() => finish(true, true)}
          >
            {t('preset.untrustedTrustAndRun')}
          </button>
        </div>
      </div>
    </div>
  );
}
