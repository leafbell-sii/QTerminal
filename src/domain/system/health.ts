import type { AppHealthDto } from '@/contracts/generated';

export function formatBuildMode(health: AppHealthDto): 'debug' | 'release' {
  return health.debugBuild ? 'debug' : 'release';
}

export function isSupportedProtocol(health: AppHealthDto, expectedVersion = 1): boolean {
  return health.protocolVersion === expectedVersion;
}
