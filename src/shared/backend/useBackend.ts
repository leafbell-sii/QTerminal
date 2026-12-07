import { createContext, useContext } from 'react';
import type { BackendApi } from '@/contracts/backendApi';

export const BackendContext = createContext<BackendApi | null>(null);
export const LiveBackendContext = createContext<boolean>(false);

export function useBackendApi(): BackendApi {
  const api = useContext(BackendContext);
  if (!api) {
    throw new Error('useBackendApi must be used within BackendProvider');
  }
  return api;
}

export function useIsLiveBackend(): boolean {
  return useContext(LiveBackendContext);
}
