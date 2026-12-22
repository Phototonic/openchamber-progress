// The check of the files the `openspec` command reads by itself, made before a command is started for a root.
//
// The command opens its configuration, a project's schemas, each change's metadata and task files and a store's identity
// file without going through the confined reader. The service holds its own reads to regular, unlinked, bounded files,
// and this module holds the command's to the same before it runs. It looks at entries through the confined reader only:
// it opens no file, follows no link and names no file-system module.
//
// What it protects against is the content of a repository. A local process that swaps a file between this check and
// the command's own read is outside it.
import { OPENSPEC_LIMITS, isRelativePath, type ConfinedReader, type ConfinedRoot, type Gap, type IncompleteReason, type Walk } from '../shared/openspec.ts';

/** The whole of one change's files may hold this much for the command to read it: far more than any task list, and still a bound. */
export const COMMAND_CHANGE_BYTES = 32 * 1024 * 1024;

const METADATA = '.openspec.yaml';
/** Below a store's root, beside its `openspec` folder. */
const STORE_IDENTITY = '.openspec-store/store.yaml';

/** A refused file, named below the `openspec` folder where it lies there. */
const refusal = (reason: IncompleteReason, file?: string): Gap => (file !== undefined && isRelativePath(file) ? { reason, file } : { reason });
/** Names are compared without case: on a system that ignores it, another spelling is the same file. */
const partsBelow = (folder: string, file: string): string[] => file.slice(folder.length + 1).toLowerCase().split('/');
/** Read whole by the command, whatever the schema: the task file and the loose Markdown files of `specs`. */
const readWhole = (parts: readonly string[]): boolean => {
  const last = parts[parts.length - 1]!;
  return (parts.length === 1 && last === 'tasks.md') || (parts[0] === 'specs' && last.endsWith('.md') && last !== 'spec.md');
};
const endedEarly = (walk: Walk): Gap => {
  const skipped = walk.skipped.find(entry => entry.reason === 'bound-reached') ?? walk.skipped.find(entry => entry.reason === 'file-unreadable');
  return refusal(skipped?.reason ?? 'bound-reached', skipped?.path);
};

/** A file that is read as a setting: absent, or a regular unlinked file within the document limit. */
async function settingRefusal(reader: ConfinedReader, base: string, relative: string, named?: string): Promise<Gap | null> {
  const found = await reader.inspect(base, relative);
  if (found.kind === 'missing') return null;
  if (found.kind === 'link') return refusal('file-linked', named);
  if (found.kind !== 'file') return refusal('file-unreadable', named);
  return (found.size ?? Infinity) > OPENSPEC_LIMITS.documentBytes ? refusal('file-oversized', named) : null;
}

/** What every command for a root reads, whichever change it is about: the configuration, the project's schemas and, for a store, its identity. */
export async function checkRootFiles(reader: ConfinedReader, root: ConfinedRoot, store: string | null): Promise<Gap | null> {
  const base = root.facts.confinementBase;
  if (store !== null) {
    const refused = await settingRefusal(reader, root.facts.canonicalPath, STORE_IDENTITY);
    if (refused) return refused;
  }
  for (const name of ['config.yaml', 'config.yml']) {
    const refused = await settingRefusal(reader, base, name, name);
    if (refused) return refused;
  }
  // Which schema a root uses is written in YAML the service does not parse, so every project schema has to pass.
  const schemas = await root.walk('schemas');
  for (const { path, reason } of schemas.skipped) {
    const parts = path === 'schemas' ? [] : partsBelow('schemas', path);
    if (parts.length < 2 || (parts.length === 2 && (parts[1] === 'schema.yaml' || reason === 'path-refused'))) return refusal(reason, path);
  }
  if (!schemas.complete) return endedEarly(schemas);
  for (const file of schemas.files) {
    const parts = partsBelow('schemas', file);
    if (parts.length !== 2 || parts[1] !== 'schema.yaml') continue;
    const refused = await settingRefusal(reader, base, file, file);
    if (refused) return refused;
  }
  return null;
}

export interface ChangeCheck {
  /** Why no command may read this change, or null. */
  refused: Gap | null;
  /**
   * The change holds a link the command does not read through, but may refuse: it then fails the whole of a command that
   * reads every change, so such a command is not used.
   */
  linked: boolean;
}

/** What a command reads of one active change: its metadata, its task files and the Markdown files of its `specs`. */
export async function checkChangeFiles(reader: ConfinedReader, root: ConfinedRoot, name: string): Promise<ChangeCheck> {
  const folder = `changes/${name}`;
  const walk = await root.walk(folder);
  let linked = false;
  const refused = (gap: Gap): ChangeCheck => ({ refused: gap, linked });
  for (const { path, reason } of walk.skipped) {
    if (path === folder || path.length <= folder.length) return refused(refusal(reason, path));
    const parts = partsBelow(folder, path);
    const last = parts[parts.length - 1]!;
    if (last !== METADATA && parts.some(part => part.startsWith('.'))) continue;
    // A name the service cannot address hides what it is: a folder of that name was not looked into.
    if (reason === 'path-refused' || last === METADATA || (parts.length === 1 && last === 'specs') || readWhole(parts)) return refused(refusal(reason, path));
    linked = true;
  }
  if (!walk.complete) return refused(endedEarly(walk));
  // A custom schema may track any file of the change, so all of them count towards the bound.
  let total = 0;
  let largest: { file: string; size: number } | null = null;
  for (const file of walk.files) {
    const parts = partsBelow(folder, file);
    const last = parts[parts.length - 1]!;
    if (last === METADATA) {
      const gap = await settingRefusal(reader, root.facts.confinementBase, file, file);
      if (gap) return refused(gap);
      continue;
    }
    if (parts.some(part => part.startsWith('.'))) continue;
    const found = await reader.inspect(root.facts.confinementBase, file);
    if (readWhole(parts) && found.kind !== 'file') return refused(refusal(found.kind === 'link' ? 'file-linked' : 'file-unreadable', file));
    const size = found.size ?? 0;
    total += size;
    if (largest === null || size > largest.size) largest = { file, size };
  }
  return total > COMMAND_CHANGE_BYTES ? refused(refusal('file-oversized', largest?.file)) : { refused: null, linked };
}
