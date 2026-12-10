/** The build tool the generated outputs are reproduced with. CI installs exactly this Bun (see the workflows), so
 * a promotion built with any other one would carry bundles CI cannot reproduce byte for byte. */
import { spawnSync } from 'node:child_process';

<<<<<<< HEAD
export const PINNED_BUN = '1.4.5';
=======
export const PINNED_BUN = '1.3.14';
>>>>>>> origin/dev

/** Throws unless the `bun` on the search path reports exactly the pinned version. */
export function requirePinnedBun(cwd = process.cwd()): void {
  const result = spawnSync('bun', ['--version'], { cwd, encoding: 'utf8' });
  const found = result.status === 0 ? result.stdout.trim() : 'no working bun';
  if (found !== PINNED_BUN)
    throw new Error(`Promotion builds with Bun ${PINNED_BUN}, the version CI reproduces them with; found ${found}. Put Bun ${PINNED_BUN} first on the search path and retry.`);
}
