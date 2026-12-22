// Command-line options shared by the rendered drivers.
import { mkdirSync } from 'node:fs';

/** The value after a named option, or undefined. An option followed by another option has no value. */
export function option(name: string, args: readonly string[] = process.argv.slice(2)): string | undefined {
  const index = args.indexOf(name), value = index < 0 ? undefined : args[index + 1];
  return value?.startsWith('--') ? undefined : value;
}

/** The driver's required `--artifacts` directory, created if needed. */
export function artifactDirectory(usage: string): string {
  const directory = option('--artifacts');
  if (!directory) throw new Error(`usage: ${usage}`);
  mkdirSync(directory, { recursive: true });
  return directory;
}
