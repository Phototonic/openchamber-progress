import type { TestContext } from 'node:test';

/** Source reads run outside the controller VM and its separate list-poll clock.
 * Drain the first response, advance the short Store retry timer only, then
 * drain the result; never fire an 8 s/3 s list refresh to settle a busy read.
 */
export function storeBusyClock(t: TestContext, settle: () => Promise<void>) {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  return async () => {
    await settle();
    t.mock.timers.tick(100);
    await settle();
  };
}
