import { BEADS_COPY_DIAGNOSTICS, type BeadsCopyDiagnostic, type BeadsCopyEvent } from './beads-copy.ts';
import type { BeadsEvent } from './beads-cli.ts';

/** Only reviewed event kinds and fields may enter the service log: fixed codes and counts, never a name, a path or bd's words. */
export function formatBeadsDiagnostic(event: BeadsEvent | BeadsCopyEvent): string | null {
  switch (event.kind) {
    case 'version-check-failed': return JSON.stringify({ kind: 'version-check-failed' });
    case 'left': return JSON.stringify({ kind: 'copy-left', diagnostic: event.diagnostic });
    case 'cleared': {
      const { state, cleared, left } = event.result;
      const retained: Partial<Record<BeadsCopyDiagnostic, number>> = {};
      for (const code of BEADS_COPY_DIAGNOSTICS) {
        const count = left.filter(entry => entry.diagnostic === code).length;
        if (count > 0) retained[code] = count;
      }
      return JSON.stringify({ kind: 'copies-cleared', state, cleared, retained });
    }
    default: return null;
  }
}

/** An observer for the service log. What repeats is written once until something else happens. */
export function createBeadsLog(write: (line: string) => void): (event: BeadsEvent | BeadsCopyEvent) => void {
  let last: string | null = null;
  return event => {
    const line = formatBeadsDiagnostic(event);
    if (line === null || line === last) return;
    last = line;
    write(line);
  };
}
