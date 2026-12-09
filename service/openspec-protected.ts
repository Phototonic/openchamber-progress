import path from 'node:path';
import { ManagedBindingError, managedBindingFile, managedDefaultStoreRoot, managedSourceRoots, readManagedBinding } from '../shared/managed-binding.ts';
import { PlatformError } from '../shared/platform.ts';

/** The code printed when the list cannot be determined and the error carries none of the service's own codes. */
export const PROTECTED_FOLDERS_UNAVAILABLE = 'agent-progress-protected-folders-unavailable';

let printed = false;
/** The service prints fixed codes only, and this one once: every command read asks again and would otherwise repeat it. */
const printOnce = (code: string): void => {
  if (printed) return;
  printed = true;
  console.error(code);
};

/**
 * The folders the service runtime folder must lie outside of: the managed binding folder, the default store root and the folder of the
 * configured store. Read when a command is about to start, never at startup, and nothing is created or written. Failing closed: when the
 * list cannot be determined it throws (after reporting a fixed code), which the run folders answer as an unusable runtime folder, so the
 * read uses files and starts nothing.
 */
export function protectedFolders(env: NodeJS.ProcessEnv = process.env, report: (code: string) => void = printOnce): string[] {
  try {
    const binding = readManagedBinding(env);
    return [path.dirname(managedBindingFile(env)), managedDefaultStoreRoot(managedSourceRoots(env).dataRoot), ...(binding ? [path.dirname(binding.database)] : [])];
  } catch (error) {
    report(error instanceof ManagedBindingError || error instanceof PlatformError ? error.code : PROTECTED_FOLDERS_UNAVAILABLE);
    throw error;
  }
}
