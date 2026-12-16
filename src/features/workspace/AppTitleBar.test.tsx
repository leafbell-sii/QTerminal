import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { BackendApi } from '@/contracts/backendApi';
import { BackendProvider } from '@/shared/backend/BackendContext';
import { createTranslator } from '@/shared/i18n';
import { useLayoutStore } from '@/stores/layoutStore';
import { AppTitleBar } from './AppTitleBar';

(globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT = true;

describe('AppTitleBar', () => {
  let host: HTMLDivElement;

  beforeEach(() => {
    useLayoutStore.getState().resetLayout();
    host = document.createElement('div');
    document.body.appendChild(host);
  });

  afterEach(() => {
    host.remove();
    vi.restoreAllMocks();
  });

  it('renders leftSlot, embedded workspace tabs, and delegates window control buttons to BackendApi', async () => {
    const api = {
      windowMinimize: vi.fn().mockResolvedValue(undefined),
      windowToggleMaximize: vi.fn().mockResolvedValue(undefined),
      windowClose: vi.fn().mockResolvedValue(undefined),
      windowIsMaximized: vi.fn().mockResolvedValue(false),
      onWindowResized: vi.fn().mockResolvedValue(() => {}),
    } as unknown as BackendApi;

    const t = createTranslator('ko');
    const root = createRoot(host);

    await act(async () => {
      root.render(
        <BackendProvider api={api} isLiveBackend>
          <AppTitleBar leftSlot={<span data-testid="picker-slot">Picker</span>} t={t} />
        </BackendProvider>,
      );
    });

    expect(host.querySelector('[data-testid="picker-slot"]')).not.toBeNull();
    expect(host.querySelector('.qt-ws-bar--embedded')).not.toBeNull();

    const winBtns = host.querySelectorAll<HTMLButtonElement>('.qt-titlebar__win-btn');
    expect(winBtns).toHaveLength(3);

    await act(async () => {
      winBtns[0]!.click();
      winBtns[1]!.click();
      winBtns[2]!.click();
    });

    expect(api.windowMinimize).toHaveBeenCalledTimes(1);
    expect(api.windowToggleMaximize).toHaveBeenCalledTimes(1);
    expect(api.windowClose).toHaveBeenCalledTimes(1);

    act(() => {
      root.unmount();
    });
  });
});
