import { setTimeout as delay } from 'node:timers/promises';
import { ProgressError } from '../../shared/progress.ts';

// Keep individual synchronous SQLite attempts short so the fixture can yield
// to the host between attempts. These settings never apply to product Stores.
export const JOURNEY_READ_STORE = { readOnly: true, busyMs: 50 } as const;

export async function readJourneyStore<T>(read: () => T, timeoutMs = 1500): Promise<T> {
  const deadline = performance.now() + timeoutMs;
  for (;;) {
    try { return read(); }
    catch (error) {
      if (!(error instanceof ProgressError) || error.code !== 'busy') throw error;
      const remaining = deadline - performance.now();
      if (remaining <= 0) throw error;
      await delay(Math.min(25, remaining));
      if (performance.now() >= deadline) throw error;
    }
  }
}
