import { invoke, isTauri } from '@tauri-apps/api/core';
import type { BackendApi } from '@/contracts/backendApi';
import type { AppHealthDto } from '@/contracts/generated';

export function isTauriRuntime(): boolean {
  return isTauri();
}

export class TauriBackend implements BackendApi {
  async getSystemHealth(): Promise<AppHealthDto> {
    return invoke<AppHealthDto>('system_health');
  }
}

export const tauriBackend: BackendApi = new TauriBackend();
