import { RUN_FOLDER_DIAGNOSTICS, type RunFolderDiagnostic } from '../shared/openspec.ts';
import type { RunnerEvent } from './openspec-cli.ts';

/** Only reviewed event kinds and fields may enter the service log. */
export function formatOpenSpecDiagnostic(event: RunnerEvent): string | null {
  switch (event.kind) {
    case 'version-check-failed':
      return JSON.stringify({ kind: event.kind, reason: event.reason });
    case 'run-folder-clear': {
      const retained: Partial<Record<RunFolderDiagnostic, number>> = {};
      for (const diagnostic of RUN_FOLDER_DIAGNOSTICS) {
        const count = event.retained[diagnostic];
        if (count !== undefined) retained[diagnostic] = count;
      }
      return JSON.stringify({ kind: event.kind, state: event.state, cleared: event.cleared, retained });
    }
    case 'run-folder-acquire-refused':
      return JSON.stringify({ kind: event.kind, reason: event.reason, cause: event.cause });
    default:
      return null;
  }
}
