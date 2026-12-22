import { createHash } from 'node:crypto';
import { lstatSync, mkdirSync, readFileSync, readdirSync, readlinkSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { BeadsCopyFs } from '../../service/beads-copy.ts';
import { nodeDialect, type DialectEntry, type DialectHandle, type DialectStat, type FsDialect } from '../../service/openspec-root.ts';
import type { RunStat } from '../../service/openspec-runfolder.ts';

// Synthetic Beads stores for the tests that find and copy them. The data files hold made-up bytes: only their names,
// sizes and places matter here. `beads-copy-real.test.ts` uses real stores.

export const JOURNAL = 'v'.repeat(32);
export const TABLE = 'kceia08f6ou2q8osge9jib0of4gflier';
export const OLD_TABLE = 'gcdh1evaj9ji10tjapaddl75njhs8q9s';
export const METADATA = { database: 'dolt', backend: 'dolt', dolt_mode: 'embedded', dolt_database: 'demo', project_id: 'cde3ceae-f03a-49db-9ba5-d34e5ef585bc' };
export const DATA_FILES: Record<string, string> = {
  manifest: '5:__DOLT__:synthetic', [JOURNAL]: 'journal bytes', [TABLE]: 'table bytes', [`${TABLE}.darc`]: 'archive bytes',
  'oldgen/manifest': '5:__DOLT__:old', [`oldgen/${OLD_TABLE}`]: 'old table bytes',
};
export const SKIPPED_FILES: Record<string, string> = { LOCK: '', 'journal.idx': 'index', nbs_manifest_2783434859: 'left by a killed bd', 'oldgen/LOCK': '' };

export const nomsOf = (project: string, database = 'demo'): string => path.join(project, '.beads', 'embeddeddolt', database, '.dolt', 'noms');
/** A `.beads` folder with metadata, everything `bd` and a project put beside it, and data unless `data` is false. */
export function plantStore(project: string, options: { data?: boolean; metadata?: unknown } = {}): string {
  const beads = path.join(project, '.beads');
  mkdirSync(path.join(beads, 'hooks'), { recursive: true });
  writeFileSync(path.join(beads, 'metadata.json'), JSON.stringify(options.metadata ?? METADATA));
  for (const [name, text] of Object.entries({ '.env': 'BEADS_MAX_ROWS=1\n', 'config.yaml': 'routing: elsewhere\n', 'hooks/on-read': '#!/bin/sh\n', 'issues.jsonl': '{}\n' })) writeFileSync(path.join(beads, name), text);
  if (options.data === false) return beads;
  const noms = nomsOf(project);
  mkdirSync(path.join(noms, 'oldgen'), { recursive: true });
  for (const [name, text] of Object.entries({ ...DATA_FILES, ...SKIPPED_FILES })) writeFileSync(path.join(noms, name), text);
  writeFileSync(path.join(noms, '..', 'repo_state.json'), '{"remotes":{"origin":{"url":"https://example.invalid/secret"}}}');
  return beads;
}

/** Names, kinds, sizes, modification times (to the nanosecond) and content hashes of everything below `dir`, and of `dir`. */
export function snapshot(dir: string): string[] {
  const out: string[] = [];
  const visit = (file: string, relative: string): void => {
    const s = lstatSync(file, { bigint: true });
    const kind = s.isSymbolicLink() ? 'link' : s.isDirectory() ? 'directory' : s.isFile() ? 'file' : 'other';
    const content = kind === 'file' ? createHash('sha256').update(readFileSync(file)).digest('hex') : kind === 'link' ? readlinkSync(file) : '';
    out.push(`${relative}|${kind}|${s.size}|${s.mtimeNs}|${content}`);
    if (kind === 'directory') for (const name of readdirSync(file).sort()) visit(path.join(file, name), `${relative}/${name}`);
  };
  visit(dir, '.');
  return out;
}

export const fault = (code: string): Error => Object.assign(new Error(code), { code });

/** The system's dialect with every path recorded and optional hooks around the calls. */
export function watchedDialect(hooks: {
  lstat?: (file: string, real: () => Promise<DialectStat | null>) => Promise<DialectStat | null>;
  open?: (file: string, real: () => Promise<DialectHandle>) => Promise<DialectHandle>;
  entries?: (directory: string, real: () => AsyncIterable<DialectEntry>) => AsyncIterable<DialectEntry>;
} = {}): FsDialect & { touched: string[]; opened: string[] } {
  const real = nodeDialect();
  const touched: string[] = [], opened: string[] = [];
  return {
    flavor: real.flavor, touched, opened,
    lstat(file) { touched.push(file); return hooks.lstat ? hooks.lstat(file, () => real.lstat(file)) : real.lstat(file); },
    realpath(file) { touched.push(file); return real.realpath(file); },
    open(file) { touched.push(file); opened.push(file); return hooks.open ? hooks.open(file, () => real.open(file)) : real.open(file); },
    entries(directory, before) { touched.push(directory); return hooks.entries ? hooks.entries(directory, () => real.entries(directory, before)) : real.entries(directory, before); },
  };
}

// ---------------------------------------------------------------------------------------------
// A Windows-style file system in memory
// ---------------------------------------------------------------------------------------------

interface Node { kind: 'directory' | 'file' | 'link'; name: string; ino: bigint; nlink: bigint; target?: string; reparse: boolean; bytes: Uint8Array; changed: number }

/** Case-insensitive, with junctions; never answers an owner or a mode. Serves as the reader's dialect and as the copy's file system. */
export class WindowsFs {
  readonly calls: string[] = [];
  /** Files that are open for reading now. */
  readonly reading: string[] = [];
  readonly faults: { op: string; match: RegExp; code: string; times: number }[] = [];
  private nodes = new Map<string, Node>();
  private next = 1n;
  clock = Date.now();

  private key(file: string): string { return path.win32.normalize(file).replace(/[\\/]+$/, '').toLowerCase(); }
  private note(op: string, file: string): void {
    this.calls.push(`${op} ${file}`);
    for (const f of this.faults) if (f.op === op && f.times > 0 && f.match.test(file)) { f.times--; throw fault(f.code); }
  }
  /** The entry's own full path, links on the way followed, the last one only when asked. */
  private resolve(file: string, followLast: boolean): string {
    const parts = path.win32.normalize(file).split('\\').filter(Boolean);
    let current = `${parts.shift()!.toUpperCase()}\\`;
    for (let i = 0; i < parts.length; i++) {
      const next = path.win32.join(current, parts[i]!);
      const node = this.nodes.get(this.key(next));
      if (!node) { if (i === parts.length - 1 && !followLast) return next; throw fault('ENOENT'); }
      current = node.kind === 'link' && (followLast || i < parts.length - 1) ? this.resolve(node.target!, true) : path.win32.join(current, node.name);
    }
    return current;
  }
  node(file: string): Node | undefined { try { return this.nodes.get(this.key(this.resolve(file, false))); } catch { return undefined; } }
  private need(file: string): Node { const node = this.node(file); if (!node) throw fault('ENOENT'); return node; }
  add(file: string, kind: Node['kind'], extra: Partial<Node> = {}): Node {
    const full = this.resolve(file, false);
    if (this.nodes.has(this.key(full))) throw fault('EEXIST');
    const node: Node = { kind, name: path.win32.basename(full), ino: this.next++, nlink: 1n, reparse: false, bytes: new Uint8Array(), changed: this.clock, ...extra };
    this.nodes.set(this.key(full), node);
    return node;
  }
  mkdirs(file: string): void { const parts = file.split('\\'); for (let i = 2; i <= parts.length; i++) { const at = parts.slice(0, i).join('\\'); if (!this.node(at)) this.add(at, 'directory'); } }
  file(file: string, text: string): void { this.mkdirs(path.win32.dirname(file)); const node = this.node(file); if (node) { node.bytes = Buffer.from(text); node.changed++; } else this.add(file, 'file', { bytes: Buffer.from(text) }); }
  drop(file: string): void { const k = this.key(this.resolve(file, false)); for (const key of [...this.nodes.keys()]) if (key === k || key.startsWith(`${k}\\`)) this.nodes.delete(key); }
  names(directory: string): string[] { const k = `${this.key(this.resolve(directory, true))}\\`; return [...this.nodes].filter(([key]) => key.startsWith(k) && !key.slice(k.length).includes('\\')).map(([, n]) => n.name).sort(); }
  plantStore(project: string): void {
    this.file(`${project}\\.beads\\metadata.json`, JSON.stringify(METADATA));
    const noms = `${project}\\.beads\\embeddeddolt\\demo\\.dolt\\noms`;
    for (const [name, text] of Object.entries({ ...DATA_FILES, ...SKIPPED_FILES })) this.file(`${noms}\\${name.replace('/', '\\')}`, text);
  }

  private stat(n: Node): DialectStat {
    return { kind: n.kind, dev: 1n, ino: n.ino, nlink: n.nlink, size: n.bytes.length, birthtimeNs: n.ino * 1000n, ctimeNs: BigInt(n.changed), changedMs: n.changed, modifiedMs: n.changed, reparse: n.reparse };
  }
  private realpath(file: string): string { this.note('realpath', file); const real = this.resolve(file, true); if (!this.nodes.has(this.key(real)) && real.length > 3) throw fault('ENOENT'); return real; }

  readonly dialect: FsDialect = {
    flavor: 'win32',
    lstat: async file => { this.note('lstat', file); const n = this.node(file); return n ? this.stat(n) : null; },
    realpath: async file => this.realpath(file),
    open: async file => {
      this.note('open', file);
      // No no-follow flag on Windows: the open follows a link.
      const n = this.need(this.resolve(file, true));
      this.reading.push(file);
      return {
        stat: async () => this.stat(n),
        read: async (buffer, position) => { this.note('read', file); const part = n.bytes.subarray(position, position + buffer.length); buffer.set(part); return part.length; },
        path: async () => null,
        close: async () => { const at = this.reading.indexOf(file); if (at >= 0) this.reading.splice(at, 1); },
      };
    },
    entries: directory => { this.note('entries', directory); const names = this.names(directory); const kindOf = (name: string) => this.need(path.win32.join(directory, name)).kind; return (async function* () { for (const name of names) yield { name, kind: kindOf(name) }; })(); },
  };

  readonly copyFs: BeadsCopyFs = {
    flavor: 'win32', uid: null,
    lstat: async file => {
      this.note('lstat', file);
      const n = this.node(file);
      if (!n) return null;
      const stat = { kind: n.kind, dev: 1n, ino: n.ino, mtimeMs: n.changed, birthtimeNs: n.ino * 1000n, reparse: n.reparse } as RunStat;
      for (const property of ['uid', 'mode']) Object.defineProperty(stat, property, { get() { throw new Error('the owner or mode was asked for on Windows'); } });
      return stat;
    },
    realpath: async file => this.realpath(file),
    realpathPlain: async file => this.realpath(file),
    readlink: async () => { throw new Error('not used'); },
    makeLink: async () => { throw new Error('not used'); },
    mkdir: async file => { this.note('mkdir', file); this.add(file, 'directory'); },
    readdir: async directory => { this.note('readdir', directory); return this.names(directory); },
    unlink: async file => { this.note('unlink', file); if (this.need(file).kind !== 'file') throw fault('EPERM'); this.drop(file); },
    rmdir: async file => {
      this.note('rmdir', file);
      const n = this.need(file);
      if (n.kind === 'file') throw fault('ENOTDIR');
      if (n.kind === 'directory' && this.names(file).length > 0) throw fault('ENOTEMPTY');
      this.nodes.delete(this.key(this.resolve(file, false)));
    },
    create: async file => {
      this.note('create', file);
      const n = this.add(file, 'file');
      return { write: async bytes => { this.note('write', file); n.bytes = Buffer.concat([n.bytes, bytes]); }, close: async () => undefined };
    },
  };
}
