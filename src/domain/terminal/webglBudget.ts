export const DEFAULT_MAX_WEBGL_CONTEXTS = 4;

/**
 * Pure WebGL context budget tracker (Spec 03 §2.2).
 * Only visible terminals (up to 4 simultaneously) may hold a WebGL context;
 * hidden or unmounted terminals must release their slot immediately.
 */
export class WebglBudgetManager {
  private readonly active = new Set<string>();
  private readonly maxContexts: number;

  constructor(maxContexts = DEFAULT_MAX_WEBGL_CONTEXTS) {
    this.maxContexts = Math.max(0, maxContexts);
  }

  acquire(sessionId: string): boolean {
    if (this.active.has(sessionId)) {
      return true;
    }
    if (this.active.size >= this.maxContexts) {
      return false;
    }
    this.active.add(sessionId);
    return true;
  }

  release(sessionId: string): boolean {
    return this.active.delete(sessionId);
  }

  has(sessionId: string): boolean {
    return this.active.has(sessionId);
  }

  activeCount(): number {
    return this.active.size;
  }

  clear(): void {
    this.active.clear();
  }
}
