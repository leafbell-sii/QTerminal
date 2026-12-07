import type { ReactNode } from 'react';
import type { BackendApi } from '@/contracts/backendApi';
import { BackendContext, LiveBackendContext } from './useBackend';

interface BackendProviderProps {
  api: BackendApi;
  isLiveBackend: boolean;
  children: ReactNode;
}

export function BackendProvider({ api, isLiveBackend, children }: BackendProviderProps) {
  return (
    <BackendContext.Provider value={api}>
      <LiveBackendContext.Provider value={isLiveBackend}>
        {children}
      </LiveBackendContext.Provider>
    </BackendContext.Provider>
  );
}
