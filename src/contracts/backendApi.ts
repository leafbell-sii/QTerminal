import type { AppHealthDto } from './generated';

export interface BackendApi {
  getSystemHealth(): Promise<AppHealthDto>;
}
