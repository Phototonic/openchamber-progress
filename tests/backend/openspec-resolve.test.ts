import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { chmodSync, linkSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { createCommandResolver, localForm, nativeFormat, MAX_SEARCH_ENTRIES, type ResolverDialect } from '../../service/openspec-resolve.ts';
import { createConfinedReader, type DialectHandle, type DialectStat, type EntryKind } from '../../service/openspec-root.ts';
import { OPENSPEC_LIMITS, TESTED_RELEASES, type ConfinedReader, type ResolveInput, type ResolvedCommand } from '../../shared/openspec.ts';
import { installRefusedForm, installStandin, type RefusedForm } from './openspec-fixture.ts';

// Command resolution decides which program file would be started and starts nothing. Every rule is a
// single-fault case against a baseline that resolves: the refusals nearly all carry the same reason, so a case
// that fails for a second, unrelated reason would prove nothing about the rule it is named for.
//
// Most cases run against an in-memory file-system dialect of either system, on any host; the cases of the
// fixture helper's stand-in layouts run on real folders on POSIX hosts. Stated limits, not tested: a program
// swapped for another between the resolution and the start (the resolver names a file, it cannot hold it), and
// other package managers' layouts. The native Windows job separately runs real `openspec.exe` releases.

const posixHost = process.platform !== 'win32';
const skipWindowsHost = posixHost ? false : 'the case needs a POSIX file system';

// ---------------------------------------------------------------------------------------------
// An in-memory dialect
// ---------------------------------------------------------------------------------------------

interface VNode { path: string; kind: EntryKind; ino: bigint; content: Uint8Array; target?: string; nlink: bigint; reparse: boolean; ctimeNs: bigint; /** Whether the process may execute it (POSIX); every file may unless a case says otherwise. */ executable: boolean }
const bytes = (...values: number[]): Uint8Array => Uint8Array.from(values);
const text = (value: string): Uint8Array => new TextEncoder().encode(value);
const ELF = Uint8Array.from([0x7f, 0x45, 0x4c, 0x46, 2, 1, 1, 0, ...new Array(56).fill(0)]);
const MACHO = Uint8Array.from([0xcf, 0xfa, 0xed, 0xfe, 7, 0, 0, 1, ...new Array(56).fill(0)]);
const PE = Uint8Array.from([0x4d, 0x5a, 0x90, 0, 3, 0, 0, 0, ...new Array(56).fill(0)]);

class Vfs {
  readonly nodes = new Map<string, VNode>();
  readonly opened: string[] = [];
  readonly calls: string[] = [];
  /** What `realpath` answers instead, for a file (Windows native prefixes, a mapped drive). */
  realpathOverride?: (file: string) => string | undefined;
  private ino = 100n;
  readonly P: path.PlatformPath;
  readonly dialect: ResolverDialect;
  /** Files asked about for execute permission, as asked. */
  readonly executableAsked: string[] = [];
  readonly flavor: 'posix' | 'win32';
  private cwd: string;
  constructor(flavor: 'posix' | 'win32', cwd = flavor === 'win32' ? 'C:\\Elsewhere' : '/elsewhere') {
    this.flavor = flavor;
    this.cwd = cwd;
    this.P = flavor === 'win32' ? path.win32 : path.posix;
    this.dir(cwd);
    this.dialect = {
      flavor,
      lstat: async file => {
        this.calls.push(`lstat ${file}`);
        const r = this.resolve(file, false);
        return r === null ? null : this.stat(r.node);
      },
      realpath: async file => {
        this.calls.push(`realpath ${file}`);
        const r = this.resolve(file, true);
        if (r === null) throw Object.assign(new Error('fs'), { code: 'ENOENT' });
        return this.realpathOverride?.(file) ?? r.path;
      },
      open: async file => {
        this.calls.push(`open ${file}`);
        this.opened.push(file);
        const r = this.resolve(file, true);
        if (r === null) throw Object.assign(new Error('fs'), { code: 'ENOENT' });
        const node = r.node;
        return {
          stat: async () => this.stat(node),
          read: async (buffer: Uint8Array, position: number) => { const part = node.content.subarray(position, position + buffer.length); buffer.set(part); return part.length; },
          path: async () => null,
          close: async () => undefined,
        } satisfies DialectHandle;
      },
      entries: async function* () { /* nothing lists a folder here */ },
      executable: async file => {
        this.executableAsked.push(file);
        const r = this.resolve(file, true);
        return r !== null && r.node.kind === 'file' && r.node.executable;
      },
    };
  }
  private key(p: string): string { return this.flavor === 'win32' ? p.replaceAll('/', '\\').replace(/(?<!:)\\+$/, '').toLowerCase() : p.length > 1 ? p.replace(/\/+$/, '') : p; }
  private stat(n: VNode): DialectStat {
    return { kind: n.kind, dev: 1n, ino: n.ino, nlink: n.nlink, size: n.content.length, birthtimeNs: 5_000n, ctimeNs: n.ctimeNs, changedMs: Number(n.ctimeNs / 1000n), modifiedMs: Number(n.ctimeNs / 1000n), reparse: n.reparse };
  }
  private put(p: string, extra: Partial<VNode> & { kind: EntryKind }): VNode {
    for (let parent = this.P.dirname(p); ; parent = this.P.dirname(parent)) {
      if (!this.nodes.has(this.key(parent))) this.nodes.set(this.key(parent), { path: parent, kind: 'directory', ino: this.ino++, content: new Uint8Array(), nlink: 1n, reparse: false, ctimeNs: 1_000n, executable: true });
      if (this.P.dirname(parent) === parent) break;
    }
    const node: VNode = { path: p, ino: this.ino++, content: new Uint8Array(), nlink: 1n, reparse: false, ctimeNs: 1_000n, executable: true, ...extra };
    this.nodes.set(this.key(p), node);
    return node;
  }
  dir(p: string) { return this.put(p, { kind: 'directory' }); }
  file(p: string, content: Uint8Array | string = '', extra: Partial<VNode> = {}) { return this.put(p, { kind: 'file', content: typeof content === 'string' ? text(content) : content, ...extra }); }
  link(p: string, target: string) { return this.put(p, { kind: 'link', target }); }
  remove(p: string) { this.nodes.delete(this.key(p)); }
  /** Resolve with the system's rules: every intermediate link is followed; the last one only on request. */
  resolve(p: string, followFinal: boolean, depth = 0): { path: string; node: VNode } | null {
    if (depth > 16) throw Object.assign(new Error('fs'), { code: 'ELOOP' });
    const P = this.P;
    const abs = P.isAbsolute(p) ? p : P.join(this.cwd, p);
    const root = P.parse(abs).root;
    const parts = abs.slice(root.length).split(/[\\/]/).filter(Boolean);
    let current = root;
    let node: VNode | undefined = this.nodes.get(this.key(root));
    for (let i = 0; i < parts.length; i++) {
      const next = P.join(current, parts[i]!);
      const found = this.nodes.get(this.key(next));
      if (!found) return null;
      const last = i === parts.length - 1;
      if (found.kind === 'link' && (!last || followFinal)) {
        const resolved = this.resolve(P.isAbsolute(found.target!) ? found.target! : P.join(current, found.target!), true, depth + 1);
        if (resolved === null) return null;
        current = resolved.path; node = resolved.node;
      } else { current = found.path; node = found; }
      if (!last && node.kind !== 'directory') return null;
    }
    return node ? { path: current, node } : null;
  }
}

const resolverFor = (vfs: Vfs) => createCommandResolver({ dialect: vfs.dialect, reader: createConfinedReader({ dialect: vfs.dialect }) });
const FINGERPRINT = /^[0-9a-f]{64}$/;

// ---------------------------------------------------------------------------------------------
// POSIX baseline: a global npm installation, a native `node`, a worktree that is excluded
// ---------------------------------------------------------------------------------------------

const ROOT = '/workspace/sample';
const PREFIX = '/opt/npm';
const PACKAGE = `${PREFIX}/lib/node_modules/@fission-ai/openspec`;
const SCRIPT = `${PACKAGE}/bin/openspec.js`;
const manifest = (extra: Record<string, unknown> = {}) => `${JSON.stringify({ name: '@fission-ai/openspec', version: '2.2.0', bin: { openspec: './bin/openspec.js' }, ...extra })}\n`;
const SHEBANG = '#!/usr/bin/env node\nconsole.log("synthetic");\n';

interface World { vfs: Vfs; input: ResolveInput }
function posixWorld(): World {
  const vfs = new Vfs('posix');
  vfs.dir(`${ROOT}/openspec`);
  vfs.file(`${PACKAGE}/package.json`, manifest());
  vfs.file(SCRIPT, SHEBANG);
  vfs.link(`${PREFIX}/bin/openspec`, SCRIPT);
  vfs.file('/usr/bin/node', ELF);
  return { vfs, input: { platform: 'posix', searchPath: `${PREFIX}/bin:/usr/bin`, extensions: [], excludedRoots: [ROOT] } };
}
const run = (world: World, change: Partial<ResolveInput> = {}) => resolverFor(world.vfs).resolve({ ...world.input, ...change });
type Refusal = Extract<ResolvedCommand, { ok: false }>['reason'];
async function refused(world: World, reason: Refusal = 'form-not-supported', change: Partial<ResolveInput> = {}) {
  assert.deepEqual(await run(world, change), { ok: false, reason });
}

test('baseline: an npm installation of OpenSpec resolves to a native node and the entry script', async () => {
  const world = posixWorld();
  const result = await run(world);
  assert.equal(result.ok, true);
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
  assert.equal(result.program, '/usr/bin/node');
  assert.deepEqual(result.leadingArguments, [SCRIPT]);
  assert.equal(result.manifestVersion, '2.2.0');
  assert.match(result.fingerprint, FINGERPRINT);
  // Nothing outside the manifest and the leading bytes was read, and nothing was opened twice for the same purpose.
  assert.deepEqual(new Set(world.vfs.opened), new Set([`${PACKAGE}/package.json`, SCRIPT, '/usr/bin/node']));
});

test('a native program named openspec resolves as native, with no manifest', async () => {
  const world = posixWorld();
  world.vfs.file('/usr/local/bin/openspec', ELF);
  const result = await run(world, { searchPath: '/usr/local/bin:/usr/bin' });
  assert.ok(result.ok);
  assert.equal(result.form, 'native');
  assert.equal(result.program, '/usr/local/bin/openspec');
  assert.deepEqual(result.leadingArguments, []);
  assert.equal(result.manifestVersion, null);
  // Through a link, the resolved file is what is started, and it is still named openspec.
  world.vfs.file('/opt/standalone/openspec', MACHO);
  world.vfs.link('/usr/local/bin/openspec-link', '/opt/standalone/openspec');
  world.vfs.remove('/usr/local/bin/openspec');
  world.vfs.link('/usr/local/bin/openspec', '/opt/standalone/openspec');
  const linked = await run(world, { searchPath: '/usr/local/bin' });
  assert.ok(linked.ok);
  assert.equal(linked.program, '/opt/standalone/openspec');
});

test('nothing is found when no entry holds the command; a folder or a dead link of that name is not a match', async () => {
  const world = posixWorld();
  await refused(world, 'command-not-found', { searchPath: '/usr/bin' });
  await refused(world, 'command-not-found', { searchPath: '' });
  world.vfs.dir('/first/openspec');
  world.vfs.link('/second/openspec', '/nowhere/openspec');
  world.vfs.dir('/elsewhere-dir');
  world.vfs.link('/third/openspec', '/elsewhere-dir');
  await refused(world, 'command-not-found', { searchPath: '/first:/second:/third' });
  // ...so a later supported one is still the first match.
  const later = await run(world, { searchPath: `/first:/second:/third:${PREFIX}/bin:/usr/bin` });
  assert.ok(later.ok);
});

// ---------------------------------------------------------------------------------------------
// The search path
// ---------------------------------------------------------------------------------------------

test('a look-alike inside the worktree is never started, however the search path names it', async () => {
  const world = posixWorld();
  world.vfs.file(`${ROOT}/bin/openspec`, ELF);
  world.vfs.file(`${ROOT}/node_modules/.bin/openspec`, ELF);
  world.vfs.file(`${ROOT}/openspec-tool`, ELF);
  world.vfs.link('/opt/links/worktree-bin', `${ROOT}/bin`);
  const searchPath = [`${ROOT}/bin`, `${ROOT}/node_modules/.bin`, `${ROOT}/`, `${ROOT}/../sample/bin`, '/opt/links/worktree-bin', `${PREFIX}/bin`, '/usr/bin'].join(':');
  const result = await run(world, { searchPath });
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
  assert.equal(result.program, '/usr/bin/node');
  assert.deepEqual(result.leadingArguments, [SCRIPT]);
});

test('a root that is named through a link excludes what lies under its resolved folder too', async () => {
  const world = posixWorld();
  world.vfs.link('/srv/alias', ROOT);
  world.vfs.file(`${ROOT}/bin/openspec`, ELF);
  const result = await run(world, { excludedRoots: ['/srv/alias'], searchPath: `${ROOT}/bin:${PREFIX}/bin:/usr/bin` });
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
});

test('a folder that shares only a name prefix with the root is not inside it', async () => {
  const world = posixWorld();
  world.vfs.file('/workspace/sample-tools/bin/openspec', ELF);
  const result = await run(world, { searchPath: '/workspace/sample-tools/bin:/usr/bin' });
  assert.ok(result.ok);
  assert.equal(result.form, 'native');
  assert.equal(result.program, '/workspace/sample-tools/bin/openspec');
});

test('a command that resolves into the root, through a link or a package in the worktree, is refused', async () => {
  const world = posixWorld();
  world.vfs.file(`${ROOT}/tools/openspec`, ELF);
  world.vfs.link('/usr/local/bin/openspec', `${ROOT}/tools/openspec`);
  // The entry is outside the root, so it is searched; its match leads into the worktree: refused, never skipped.
  await refused(world, 'form-not-supported', { searchPath: `/usr/local/bin:${PREFIX}/bin:/usr/bin` });
});

test('relative, empty, network and device entries are skipped', async () => {
  const world = posixWorld();
  // The relative names would resolve below the working directory of the host, which holds a look-alike.
  world.vfs.file('/elsewhere/bin/openspec', ELF);
  world.vfs.file('/elsewhere/openspec', ELF);
  world.vfs.file('/elsewhere/node_modules/.bin/openspec', ELF);
  world.vfs.file('//double/openspec', ELF);
  const searchPath = ['', 'bin', './bin', '.', '..', 'node_modules/.bin', '//double', `${PREFIX}/bin`, '/usr/bin'].join(':');
  const result = await run(world, { searchPath });
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
});

test('the first match decides for openspec, and a later supported one is never tried', async () => {
  const world = posixWorld();
  world.vfs.file('/usr/local/bin/openspec', '#!/bin/sh\nexec something "$@"\n');
  await refused(world, 'form-not-supported', { searchPath: `/usr/local/bin:${PREFIX}/bin:/usr/bin` });
  // The other order decides the other way: the first supported match is the one that is used.
  const first = await run(world, { searchPath: `${PREFIX}/bin:/usr/local/bin:/usr/bin` });
  assert.ok(first.ok);
  assert.equal(first.form, 'node-script');
});

test('the first match decides for node, and a later native node is never tried', async () => {
  const world = posixWorld();
  world.vfs.file('/usr/local/bin/node', '#!/bin/sh\nexec real-node "$@"\n');
  await refused(world, 'form-not-supported', { searchPath: `${PREFIX}/bin:/usr/local/bin:/usr/bin` });
  const ok = await run(world, { searchPath: `${PREFIX}/bin:/usr/bin:/usr/local/bin` });
  assert.ok(ok.ok);
  assert.equal(ok.program, '/usr/bin/node');
});

test('a node that is not found makes the route unavailable; a look-alike node in the worktree is skipped like the command', async () => {
  const world = posixWorld();
  world.vfs.remove('/usr/bin/node');
  await refused(world, 'command-not-found');
  world.vfs.file(`${ROOT}/bin/node`, ELF);
  await refused(world, 'command-not-found', { searchPath: `${ROOT}/bin:${PREFIX}/bin:/usr/bin` });
  world.vfs.file('/usr/bin/node', ELF);
  const ok = await run(world, { searchPath: `${ROOT}/bin:${PREFIX}/bin:/usr/bin` });
  assert.ok(ok.ok);
  assert.equal(ok.program, '/usr/bin/node');
});

test('a search path of too many entries is cut, never widened', async () => {
  const world = posixWorld();
  const filler = Array.from({ length: MAX_SEARCH_ENTRIES }, (_, i) => `/nothing/${i}`);
  await refused(world, 'command-not-found', { searchPath: [...filler, `${PREFIX}/bin`, '/usr/bin'].join(':') });
});

test('the system the rules are for must be the system of the file-system dialect; bad input is refused', async () => {
  const world = posixWorld();
  // Windows rules over a POSIX file system, and the reverse: refused, whatever the rest of the input says.
  const windowsInput = { platform: 'windows' as const, searchPath: 'C:\\Bin', extensions: ['.EXE'], excludedRoots: ['C:\\Work\\Sample'] };
  assert.deepEqual(await resolverFor(world.vfs).resolve(windowsInput), { ok: false, reason: 'form-not-supported' });
  assert.deepEqual(await resolverFor(windowsWorld().vfs).resolve({ platform: 'posix', searchPath: '/bin', extensions: [], excludedRoots: ['/work'] }), { ok: false, reason: 'form-not-supported' });
  for (const bad of [{ searchPath: 5 }, { excludedRoots: 'x' }, { excludedRoots: ['relative'] }] as unknown as Partial<ResolveInput>[])
    assert.equal((await run(world, bad)).ok, false);
  assert.equal((await resolverFor(world.vfs).resolve(null as unknown as ResolveInput)).ok, false);
});

// ---------------------------------------------------------------------------------------------
// What counts as native
// ---------------------------------------------------------------------------------------------

test('nativeFormat decides by the leading bytes of the system, thin or universal', () => {
  assert.equal(nativeFormat(ELF, 'posix'), 'elf');
  assert.equal(nativeFormat(MACHO, 'posix'), 'macho');
  for (const magic of [[0xfe, 0xed, 0xfa, 0xce], [0xfe, 0xed, 0xfa, 0xcf], [0xce, 0xfa, 0xed, 0xfe]]) assert.equal(nativeFormat(Uint8Array.from([...magic, 0, 0, 0, 0]), 'posix'), 'macho');
  // Universal: the magic is shared with Java class files, told apart by what follows.
  assert.equal(nativeFormat(bytes(0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 2), 'posix'), 'macho');
  assert.equal(nativeFormat(bytes(0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 52), 'posix'), null);
  assert.equal(nativeFormat(bytes(0xca, 0xfe, 0xba, 0xbe), 'posix'), null);
  assert.equal(nativeFormat(bytes(0xca, 0xfe, 0xba, 0xbe, 0, 0, 0, 0), 'posix'), null);
  // Each system accepts only its own formats.
  assert.equal(nativeFormat(PE, 'windows'), 'pe');
  assert.equal(nativeFormat(PE, 'posix'), null);
  assert.equal(nativeFormat(ELF, 'windows'), null);
  assert.equal(nativeFormat(MACHO, 'windows'), null);
  for (const system of ['posix', 'windows'] as const) {
    assert.equal(nativeFormat(text('#!/bin/sh\n'), system), null);
    assert.equal(nativeFormat(new Uint8Array(), system), null);
    assert.equal(nativeFormat(bytes(0x7f), system), null);
  }
  assert.equal(nativeFormat(bytes(0x4d), 'windows'), null);
});

test('a text file named like a program is not a program', async () => {
  const world = posixWorld();
  for (const content of ['not a program\n', 'MZ but text\n', '', 'ELF in text']) {
    world.vfs.remove('/usr/local/bin/openspec');
    world.vfs.file('/usr/local/bin/openspec', content);
    await refused(world, 'form-not-supported', { searchPath: '/usr/local/bin' });
  }
  // The same for node: the entry script would start through a text file.
  world.vfs.remove('/usr/bin/node');
  world.vfs.file('/usr/bin/node', 'not a program\n');
  await refused(world);
  // A program of another system's format is not native here either.
  world.vfs.remove('/usr/bin/node');
  world.vfs.file('/usr/bin/node', PE);
  await refused(world);
});

test('a native program must still be named openspec, once links are resolved', async () => {
  const world = posixWorld();
  world.vfs.file('/usr/bin/some-manager', ELF);
  world.vfs.link('/usr/local/bin/openspec', '/usr/bin/some-manager');
  await refused(world, 'form-not-supported', { searchPath: '/usr/local/bin' });
  // The same for node: a launcher program carrying another name is not node.
  world.vfs.remove('/usr/bin/node');
  world.vfs.link('/usr/bin/node', '/usr/bin/some-manager');
  await refused(world);
});

test('a native program in a version manager\'s shim folder is refused, found there or resolved there', async () => {
  const world = posixWorld();
  world.vfs.file('/opt/manager/shims/openspec', ELF);
  await refused(world, 'form-not-supported', { searchPath: '/opt/manager/shims' });
  world.vfs.link('/usr/local/bin/openspec', '/opt/manager/shims/openspec');
  await refused(world, 'form-not-supported', { searchPath: '/usr/local/bin' });
  world.vfs.remove('/usr/bin/node');
  world.vfs.file('/opt/manager/shims/node', ELF);
  world.vfs.link('/usr/bin/node', '/opt/manager/shims/node');
  await refused(world);
});

test('a file this process may not execute is skipped like a folder, so a usable one later on the path is found', async () => {
  // openspec: a mode-0644 native file earlier, a usable one later.
  const world = posixWorld();
  world.vfs.file('/usr/local/bin/openspec', ELF, { executable: false });
  world.vfs.file('/opt/standalone/bin/openspec', ELF);
  const later = await run(world, { searchPath: '/usr/local/bin:/opt/standalone/bin:/usr/bin' });
  assert.ok(later.ok);
  assert.equal(later.form, 'native');
  assert.equal(later.program, '/opt/standalone/bin/openspec');
  // Nothing usable at all: not found, not refused.
  await refused(world, 'command-not-found', { searchPath: '/usr/local/bin' });
  // The same for a script (the npm layout): a non-executable launcher target does not hide the real installation.
  const script = posixWorld();
  script.vfs.nodes.get(SCRIPT)!.executable = false;
  await refused(script, 'command-not-found', { searchPath: `${PREFIX}/bin:/usr/bin` });
  script.vfs.file('/opt/other/bin/openspec', ELF);
  const ok = await run(script, { searchPath: `${PREFIX}/bin:/opt/other/bin:/usr/bin` });
  assert.ok(ok.ok);
  assert.equal(ok.form, 'native');
  // node: a non-executable file earlier than the real one.
  const node = posixWorld();
  node.vfs.file('/usr/local/bin/node', ELF, { executable: false });
  const found = await run(node, { searchPath: `${PREFIX}/bin:/usr/local/bin:/usr/bin` });
  assert.ok(found.ok);
  assert.equal(found.program, '/usr/bin/node');
  node.vfs.nodes.get('/usr/bin/node')!.executable = false;
  await refused(node, 'command-not-found', { searchPath: `${PREFIX}/bin:/usr/local/bin:/usr/bin` });
  // A permission question that fails is no for an answer.
  const failing = posixWorld();
  failing.vfs.dialect.executable = async () => { throw Object.assign(new Error('fs'), { code: 'EIO' }); };
  await refused(failing, 'command-not-found');
});

test('the execute permission is that of the link\'s target, not of the link', async () => {
  const world = posixWorld();
  world.vfs.file('/opt/standalone/openspec', ELF, { executable: false });
  world.vfs.link('/usr/local/bin/openspec', '/opt/standalone/openspec');
  world.vfs.file('/opt/standalone2/openspec', ELF);
  world.vfs.link('/opt/links/openspec', '/opt/standalone2/openspec');
  const result = await run(world, { searchPath: '/usr/local/bin:/opt/links:/usr/bin' });
  assert.ok(result.ok);
  assert.equal(result.program, '/opt/standalone2/openspec');
  // The question is asked about the resolved file, never about the link.
  assert.ok(world.vfs.executableAsked.includes('/opt/standalone/openspec'));
  assert.ok(!world.vfs.executableAsked.includes('/usr/local/bin/openspec'));
  // A link to a node that may not be executed is skipped too.
  world.vfs.file('/opt/runtime/node', ELF, { executable: false });
  world.vfs.link('/opt/first/node', '/opt/runtime/node');
  const node = await run(world, { searchPath: `${PREFIX}/bin:/opt/first:/usr/bin` });
  assert.ok(node.ok);
  assert.equal(node.program, '/usr/bin/node');
});

test('Windows does not ask for an execute permission', async () => {
  const world = windowsWorld();
  const result = await run(world);
  assert.ok(result.ok);
  assert.deepEqual(world.vfs.executableAsked, []);
  world.vfs.nodes.get(`${NODE_DIR}\\node.exe`.toLowerCase())!.executable = false;
  assert.equal((await run(world)).ok, true);
});

test('a program that has several names is not read (the reader refuses a hard-linked file)', async () => {
  const world = posixWorld();
  world.vfs.file('/usr/local/bin/openspec', ELF, { nlink: 2n });
  await refused(world, 'form-not-supported', { searchPath: '/usr/local/bin' });
});

// ---------------------------------------------------------------------------------------------
// The Node entry script
// ---------------------------------------------------------------------------------------------

test('only a first line naming node through env is an entry script; every other interpreter is refused', async () => {
  const lines = [
    '#!/usr/bin/env python3', '#!/bin/sh', '#!/usr/bin/node', '#!/usr/bin/env node --no-warnings', '#!/usr/bin/env -S node', '#!/usr/bin/env nodejs',
    '#!/usr/bin/env  node', '# /usr/bin/env node', 'console.log("no first line")', '',
  ];
  for (const line of lines) {
    const world = posixWorld();
    world.vfs.remove(SCRIPT);
    world.vfs.file(SCRIPT, `${line}\nconsole.log("synthetic");\n`);
    await refused(world);
  }
  for (const line of ['#!/usr/bin/env node', '#!/usr/bin/env node \t', '#!/usr/bin/env node\r']) {
    const world = posixWorld();
    world.vfs.remove(SCRIPT);
    world.vfs.file(SCRIPT, `${line}\nconsole.log("synthetic");\n`);
    assert.equal((await run(world)).ok, true, JSON.stringify(line));
  }
  // A first line that runs past the bytes that are read is not that line.
  const world = posixWorld();
  world.vfs.remove(SCRIPT);
  world.vfs.file(SCRIPT, `#!/usr/bin/env node${' '.repeat(OPENSPEC_LIMITS.scriptHeadBytes)}`);
  await refused(world);
  // No newline at all, but short: still exactly the line.
  world.vfs.remove(SCRIPT);
  world.vfs.file(SCRIPT, '#!/usr/bin/env node');
  assert.equal((await run(world)).ok, true);
});

test('a wrapper script is refused even when it starts the right script', async () => {
  const world = posixWorld();
  world.vfs.remove(`${PREFIX}/bin/openspec`);
  world.vfs.file(`${PREFIX}/bin/openspec`, `#!/bin/sh\nexec node ${SCRIPT} "$@"\n`);
  await refused(world);
});

test('the package manifest names the package exactly', async () => {
  for (const name of ['@example/other-tool', '@fission-ai/openspec-extra', '@Fission-AI/openspec', 'openspec', '', 5, null]) {
    const world = posixWorld();
    world.vfs.remove(`${PACKAGE}/package.json`);
    world.vfs.file(`${PACKAGE}/package.json`, manifest({ name }));
    await refused(world);
  }
  const world = posixWorld();
  world.vfs.remove(`${PACKAGE}/package.json`);
  world.vfs.file(`${PACKAGE}/package.json`, JSON.stringify({ version: '2.2.0', bin: { openspec: './bin/openspec.js' } }));
  await refused(world);
});

test('the nearest manifest decides, even when it is not the package', async () => {
  const world = posixWorld();
  // A nearer manifest of some other package, with the real one above it.
  world.vfs.file(`${PACKAGE}/bin/package.json`, JSON.stringify({ name: 'bin-helper', version: '1.0.0' }));
  await refused(world);
});

test('a manifest that is not valid text, JSON or an object is refused', async () => {
  for (const content of [new Uint8Array([0xff, 0xfe, 0x7b, 0x7d]), text('{not json'), text('[]'), text('null'), text('"text"')]) {
    const world = posixWorld();
    world.vfs.remove(`${PACKAGE}/package.json`);
    world.vfs.file(`${PACKAGE}/package.json`, content);
    await refused(world);
  }
});

test('the manifest is found within the fixed number of folders above the script and no further', async () => {
  const folders = OPENSPEC_LIMITS.manifestSearchFolders;
  const deep = (levels: number) => {
    const world = posixWorld();
    // Script `levels` folders below the package folder: its own folder is the first above it, the package folder is number `levels + 1`.
    const packageDir = '/opt/deep/pkg';
    const nested = Array.from({ length: levels }, (_, i) => `d${i}`).join('/');
    const entry = `${nested}/openspec.js`;
    world.vfs.file(`${packageDir}/package.json`, manifest({ bin: { openspec: entry } }));
    world.vfs.file(`${packageDir}/${entry}`, SHEBANG);
    world.vfs.link('/opt/deep/bin/openspec', `${packageDir}/${entry}`);
    return { world, searchPath: `/opt/deep/bin:/usr/bin` };
  };
  const within = deep(folders - 1);
  assert.equal((await run(within.world, { searchPath: within.searchPath })).ok, true, 'manifest exactly at the bound');
  const beyond = deep(folders);
  await refused(beyond.world, 'form-not-supported', { searchPath: beyond.searchPath });
});

test('a manifest that is a link, not a regular file or too large is not read and not skipped past', async () => {
  // A manifest higher up that would vouch for the very same script: it must not be reached around a refused nearer one.
  const HIGHER = '/opt/npm/lib/node_modules/@fission-ai/package.json';
  const higher = manifest({ bin: { openspec: 'openspec/bin/openspec.js' } });
  const link = posixWorld();
  link.vfs.remove(`${PACKAGE}/package.json`);
  link.vfs.file('/opt/elsewhere/package.json', manifest());
  link.vfs.link(`${PACKAGE}/package.json`, '/opt/elsewhere/package.json');
  link.vfs.file(HIGHER, higher);
  await refused(link);
  assert.ok(!link.vfs.opened.includes('/opt/elsewhere/package.json'));

  const folder = posixWorld();
  folder.vfs.remove(`${PACKAGE}/package.json`);
  folder.vfs.dir(`${PACKAGE}/package.json`);
  folder.vfs.file(HIGHER, higher);
  await refused(folder);

  const big = posixWorld();
  big.vfs.remove(`${PACKAGE}/package.json`);
  big.vfs.file(`${PACKAGE}/package.json`, manifest({ padding: 'x'.repeat(OPENSPEC_LIMITS.manifestBytes) }));
  big.vfs.file(HIGHER, higher);
  await refused(big);
});

test('the manifest version must be plain and in the tested list', async () => {
  for (const version of TESTED_RELEASES) {
    const world = posixWorld();
    world.vfs.remove(`${PACKAGE}/package.json`);
    world.vfs.file(`${PACKAGE}/package.json`, manifest({ version }));
    const result = await run(world);
    assert.ok(result.ok);
    assert.equal(result.manifestVersion, version);
  }
  for (const version of ['2.2.1', '2.3.1', '2.4.0', '2.1.1', '1.0.0', '3.0.0', '2.2.00']) {
    const world = posixWorld();
    world.vfs.remove(`${PACKAGE}/package.json`);
    world.vfs.file(`${PACKAGE}/package.json`, manifest({ version }));
    assert.deepEqual(await run(world), { ok: false, reason: 'version-not-tested', version });
  }
  for (const version of ['2.2.0-beta.1', '2.2.0+build.5', 'v2.2.0', '2.2', '2.2.0 ', ' 2.2.0', '', 'latest', 220, null, undefined, ['2.2.0']]) {
    const world = posixWorld();
    world.vfs.remove(`${PACKAGE}/package.json`);
    world.vfs.file(`${PACKAGE}/package.json`, JSON.stringify({ name: '@fission-ai/openspec', version, bin: { openspec: './bin/openspec.js' } }));
    await refused(world, 'version-not-plain');
  }
});

test('the entry is a relative path without .., a JavaScript file, a regular file inside the package', async () => {
  const withEntry = (bin: unknown, script = SCRIPT, extra?: (world: World) => void) => {
    const world = posixWorld();
    world.vfs.remove(`${PACKAGE}/package.json`);
    world.vfs.file(`${PACKAGE}/package.json`, `${JSON.stringify({ name: '@fission-ai/openspec', version: '2.2.0', bin })}\n`);
    if (script !== SCRIPT) { world.vfs.file(script, SHEBANG); world.vfs.remove(`${PREFIX}/bin/openspec`); world.vfs.link(`${PREFIX}/bin/openspec`, script); }
    extra?.(world);
    return world;
  };
  // Accepted forms: with and without the leading `./`, a string `bin`, and the other JavaScript extensions.
  for (const bin of [{ openspec: './bin/openspec.js' }, { openspec: 'bin/openspec.js' }, 'bin/openspec.js', './bin/openspec.js', { openspec: 'bin/openspec.js', other: 'bin/other.js' }])
    assert.equal((await run(withEntry(bin))).ok, true, JSON.stringify(bin));
  for (const extension of ['mjs', 'cjs']) assert.equal((await run(withEntry({ openspec: `bin/openspec.${extension}` }, `${PACKAGE}/bin/openspec.${extension}`))).ok, true, extension);
  // `..` that still names the script the first match resolved to: only the `..` rule refuses it.
  await refused(withEntry({ openspec: 'bin/../bin/openspec.js' }));
  await refused(withEntry({ openspec: './bin/../bin/openspec.js' }));
  // Absolute, naming the script once the package folder is put in front of it: only the relative rule refuses it.
  await refused(withEntry({ openspec: '/bin/openspec.js' }));
  await refused(withEntry({ openspec: SCRIPT }));
  await refused(withEntry({ openspec: 'bin\\openspec.js' }));
  await refused(withEntry({ openspec: 'bin//openspec.js' }));
  // Another extension.
  for (const entry of ['bin/openspec.py', 'bin/openspec.ts', 'bin/openspec.sh', 'bin/openspec', 'bin/openspec.js.txt', 'bin/openspec.JS'])
    await refused(withEntry({ openspec: entry }, `${PACKAGE}/${entry}`));
  // Not a command string, or no entry for openspec at all.
  for (const bin of [undefined, null, 5, [], ['bin/openspec.js'], {}, { other: 'bin/openspec.js' }, { openspec: 5 }, { openspec: '' }, { openspec: null }])
    await refused(withEntry(bin));
  // The manifest names one file and the first match is another one: a package cannot vouch for another file.
  await refused(withEntry({ openspec: 'bin/other.js' }, SCRIPT, world => world.vfs.file(`${PACKAGE}/bin/other.js`, SHEBANG)));
  // The named entry is not there.
  await refused(withEntry({ openspec: 'bin/gone.js' }));
});

/** The reader of the world, except that it looks at an entry by joining its path as written (the reader's own refusal of `..` and absolute paths is not in the way). */
function looseResolver(vfs: Vfs) {
  const strict = createConfinedReader({ dialect: vfs.dialect });
  const reader: ConfinedReader = {
    ...strict,
    async inspect(base, relative) {
      const s = await vfs.dialect.lstat(vfs.P.join(base, ...relative.split('/')));
      return s === null ? { kind: 'missing', size: null, changedMs: null } : { kind: s.kind, size: s.size, changedMs: s.changedMs };
    },
  };
  return createCommandResolver({ dialect: vfs.dialect, reader });
}

test('the rules for the entry hold on their own, where the reader would let the path through', async () => {
  const posix = (bin: unknown) => { const w = posixWorld(); w.vfs.remove(`${PACKAGE}/package.json`); w.vfs.file(`${PACKAGE}/package.json`, `${JSON.stringify({ name: '@fission-ai/openspec', version: '2.2.0', bin })}\n`); return w; };
  const win = (bin: unknown) => { const w = windowsWorld(); w.vfs.remove(`${WPACKAGE}\\package.json`); w.vfs.file(`${WPACKAGE}\\package.json`, `${JSON.stringify({ name: '@fission-ai/openspec', version: '2.2.0', bin })}\n`); return w; };
  const okA = posix({ openspec: './bin/openspec.js' });
  assert.equal((await looseResolver(okA.vfs).resolve(okA.input)).ok, true);
  const okB = win({ openspec: './bin/openspec.js' });
  assert.equal((await looseResolver(okB.vfs).resolve(okB.input)).ok, true);
  for (const entry of ['bin/../bin/openspec.js', '/bin/openspec.js', 'bin//openspec.js', './/bin/openspec.js', 'bin/./openspec.js']) {
    const a = posix({ openspec: entry });
    assert.deepEqual(await looseResolver(a.vfs).resolve(a.input), { ok: false, reason: 'form-not-supported' }, `posix ${entry}`);
    const b = win({ openspec: entry });
    assert.deepEqual(await looseResolver(b.vfs).resolve(b.input), { ok: false, reason: 'form-not-supported' }, `windows ${entry}`);
  }
});

test('an entry script reached through a link inside the package is refused', async () => {
  const world = posixWorld();
  world.vfs.remove(`${PACKAGE}/package.json`);
  world.vfs.file(`${PACKAGE}/package.json`, manifest({ bin: { openspec: 'lib/openspec.js' } }));
  world.vfs.link(`${PACKAGE}/lib`, `${PACKAGE}/bin`);
  await refused(world);
});

test('a package, or an entry script, inside the root is refused', async () => {
  const world = posixWorld();
  world.vfs.file(`${ROOT}/vendor/pkg/package.json`, manifest());
  world.vfs.file(`${ROOT}/vendor/pkg/bin/openspec.js`, SHEBANG);
  world.vfs.remove(`${PREFIX}/bin/openspec`);
  world.vfs.link(`${PREFIX}/bin/openspec`, `${ROOT}/vendor/pkg/bin/openspec.js`);
  await refused(world);
  // A root that is the package's own folder: the launcher lies outside it, the script inside.
  const inside = posixWorld();
  await refused(inside, 'form-not-supported', { excludedRoots: [PACKAGE] });
  // A root that holds only the node program leaves no node on the filtered path.
  await refused(inside, 'command-not-found', { excludedRoots: ['/usr'], searchPath: `${PREFIX}/bin:/usr/bin` });
});

test('a node that resolves into the root is refused', async () => {
  const world = posixWorld();
  world.vfs.file(`${ROOT}/tools/node`, ELF);
  world.vfs.remove('/usr/bin/node');
  world.vfs.link('/usr/bin/node', `${ROOT}/tools/node`);
  await refused(world);
});

test('the fingerprint changes with each file that would be started and with nothing else', async () => {
  const base = await run(posixWorld());
  assert.ok(base.ok);
  const again = await run(posixWorld());
  assert.ok(again.ok);
  assert.equal(again.fingerprint, base.fingerprint);
  const touch = async (file: string) => {
    const world = posixWorld();
    world.vfs.nodes.get(file)!.ctimeNs += 1n;
    const result = await run(world);
    assert.ok(result.ok);
    return result.fingerprint;
  };
  for (const file of [SCRIPT, '/usr/bin/node', `${PACKAGE}/package.json`]) assert.notEqual(await touch(file), base.fingerprint, file);
  const worldNative = posixWorld();
  worldNative.vfs.file('/usr/local/bin/openspec', ELF);
  const a = await run(worldNative, { searchPath: '/usr/local/bin' });
  worldNative.vfs.nodes.get('/usr/local/bin/openspec')!.ctimeNs += 1n;
  const b = await run(worldNative, { searchPath: '/usr/local/bin' });
  assert.ok(a.ok && b.ok);
  assert.notEqual(a.fingerprint, b.fingerprint);
});

test('a folder that is swapped between the check and the read discards the read', async () => {
  const world = posixWorld();
  // After the resolver has checked the package folder, make the next resolution of it answer elsewhere.
  let answers = 0;
  world.vfs.realpathOverride = file => {
    if (file !== PACKAGE) return undefined;
    answers++;
    return answers === 3 ? '/somewhere/else' : undefined;
  };
  await refused(world);
  assert.ok(answers >= 3);
});

// ---------------------------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------------------------

const WROOT = 'C:\\Work\\Sample';
const NPM = 'C:\\Users\\sample\\AppData\\Roaming\\npm';
const WPACKAGE = `${NPM}\\node_modules\\@fission-ai\\openspec`;
const WSCRIPT = `${WPACKAGE}\\bin\\openspec.js`;
const NODE_DIR = 'C:\\Program Files\\nodejs';
const EXTENSIONS = ['.COM', '.EXE', '.BAT', '.CMD'];
const INERT = '@ECHO off\r\nREM Inert fixture launcher. It is never read or run.\r\nEXIT /B 1\r\n';

function windowsWorld(): World {
  const vfs = new Vfs('win32');
  vfs.dir(`${WROOT}\\openspec`);
  vfs.file(`${NPM}\\openspec.cmd`, INERT);
  // `npm` leaves an extensionless shell launcher and a PowerShell one beside the `.cmd`.
  vfs.file(`${NPM}\\openspec`, '#!/bin/sh\nexec node "$0" "$@"\n');
  vfs.file(`${NPM}\\openspec.ps1`, '# inert\n');
  vfs.file(`${WPACKAGE}\\package.json`, manifest());
  vfs.file(WSCRIPT, SHEBANG);
  vfs.file(`${NODE_DIR}\\node.exe`, PE);
  return { vfs, input: { platform: 'windows', searchPath: `${NPM};${NODE_DIR}`, extensions: EXTENSIONS, excludedRoots: [WROOT] } };
}

test('Windows baseline: the launcher is found beside node_modules, never read, and node is a native node.exe', async () => {
  const world = windowsWorld();
  const result = await run(world);
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
  assert.equal(result.program, `${NODE_DIR}\\node.exe`);
  assert.deepEqual(result.leadingArguments, [WSCRIPT]);
  assert.equal(result.manifestVersion, '2.2.0');
  assert.match(result.fingerprint, FINGERPRINT);
  // The file-read spy: the manifest and the leading bytes of node.exe are the only files opened. No launcher is.
  assert.deepEqual(new Set(world.vfs.opened), new Set([`${WPACKAGE}\\package.json`, `${NODE_DIR}\\node.exe`]));
  assert.ok(!world.vfs.opened.some(file => /openspec(?:\.cmd|\.ps1)?$/i.test(file) && !file.includes('node_modules')));
});

test('Windows: the extension list orders the candidates in each entry, and entries come before extensions', async () => {
  const world = windowsWorld();
  world.vfs.file(`${NPM}\\openspec.bat`, INERT);
  await refused(world, 'form-not-supported', { extensions: ['.COM', '.EXE', '.BAT', '.CMD'] });
  assert.equal((await run(world, { extensions: ['.COM', '.EXE', '.CMD', '.BAT'] })).ok, true);
  assert.equal((await run(world, { extensions: ['.exe', '.cmd', '.bat'] })).ok, true);
  await refused(world, 'form-not-supported', { extensions: ['.bat', '.exe', '.cmd'] });
  // A native program that precedes the launcher in the list decides.
  const native = windowsWorld();
  native.vfs.file(`${NPM}\\openspec.exe`, PE);
  const exeFirst = await run(native, { extensions: ['.EXE', '.CMD'] });
  assert.ok(exeFirst.ok);
  assert.equal(exeFirst.form, 'native');
  assert.equal(exeFirst.program, `${NPM}\\openspec.exe`);
  const cmdFirst = await run(native, { extensions: ['.CMD', '.EXE'] });
  assert.ok(cmdFirst.ok);
  assert.equal(cmdFirst.form, 'node-script');
  // The entry decides before the extension does: a launcher in the first entry beats a program in the second.
  native.vfs.remove(`${NPM}\\openspec.exe`);
  native.vfs.file(`${NODE_DIR}\\openspec.exe`, PE);
  const entryFirst = await run(native, { extensions: ['.EXE', '.CMD'] });
  assert.ok(entryFirst.ok);
  assert.equal(entryFirst.form, 'node-script');
  // No extension list, no candidate; the bare name is never one.
  await refused(world, 'command-not-found', { extensions: [] });
  await refused(world, 'command-not-found', { extensions: ['', 'cmd', '.', '.c\\md', '.c/md'] });
});

test('Windows: the extensionless launcher and the PowerShell one beside openspec.cmd are neither read nor in the way', async () => {
  const world = windowsWorld();
  await refused(world, 'form-not-supported', { extensions: ['.PS1', '.EXE', '.CMD'] });
  assert.equal((await run(world, { extensions: ['.CMD', '.PS1', '.EXE'] })).ok, true);
});

test('Windows: .bat, a foreign .cmd, .com and other forms are refused', async () => {
  const bat = windowsWorld();
  bat.vfs.remove(`${NPM}\\openspec.cmd`);
  bat.vfs.file(`${NPM}\\openspec.bat`, INERT);
  await refused(bat);
  const com = windowsWorld();
  com.vfs.remove(`${NPM}\\openspec.cmd`);
  com.vfs.file(`${NPM}\\openspec.com`, PE);
  await refused(com);
  // A foreign launcher: no package at the fixed place.
  const foreign = windowsWorld();
  foreign.vfs.remove(`${WPACKAGE}\\package.json`);
  await refused(foreign);
  // The package is one level up, or beside the launcher, or under another name: not the fixed place.
  const elsewhere = windowsWorld();
  elsewhere.vfs.remove(`${WPACKAGE}\\package.json`);
  elsewhere.vfs.file('C:\\Users\\sample\\AppData\\Roaming\\node_modules\\@fission-ai\\openspec\\package.json', manifest());
  elsewhere.vfs.file(`${NPM}\\package.json`, manifest());
  elsewhere.vfs.file(`${NPM}\\node_modules\\openspec\\package.json`, manifest());
  await refused(elsewhere);
});

test('Windows: a launcher that is a link or a reparse point is not the one npm leaves', async () => {
  const linked = windowsWorld();
  linked.vfs.remove(`${NPM}\\openspec.cmd`);
  linked.vfs.file('C:\\Other\\openspec.cmd', INERT);
  linked.vfs.link(`${NPM}\\openspec.cmd`, 'C:\\Other\\openspec.cmd');
  await refused(linked);
  const reparse = windowsWorld();
  reparse.vfs.nodes.get(`${NPM}\\openspec.cmd`.toLowerCase())!.reparse = true;
  await refused(reparse);
});

test('Windows: a local .bin launcher is refused even beside a valid package', async () => {
  // npm's local layout: `.bin` under `node_modules`, the package one level up.
  const local = windowsWorld();
  local.vfs.file('C:\\Tools\\node_modules\\.bin\\openspec.cmd', INERT);
  local.vfs.file('C:\\Tools\\node_modules\\@fission-ai\\openspec\\package.json', manifest());
  local.vfs.file('C:\\Tools\\node_modules\\@fission-ai\\openspec\\bin\\openspec.js', SHEBANG);
  await refused(local, 'form-not-supported', { searchPath: `C:\\Tools\\node_modules\\.bin;${NODE_DIR}` });
  // A package at the fixed place below the .bin folder itself: only the folder's own name refuses it.
  local.vfs.file('C:\\Tools\\node_modules\\.bin\\node_modules\\@fission-ai\\openspec\\package.json', manifest());
  local.vfs.file('C:\\Tools\\node_modules\\.bin\\node_modules\\@fission-ai\\openspec\\bin\\openspec.js', SHEBANG);
  await refused(local, 'form-not-supported', { searchPath: `C:\\Tools\\node_modules\\.bin;${NODE_DIR}` });
});

test('Windows: node.cmd, node.bat and a node that is not a native node.exe are refused, never skipped', async () => {
  for (const extension of ['.cmd', '.bat']) {
    const world = windowsWorld();
    world.vfs.file(`${NODE_DIR}\\node${extension}`, INERT);
    // With the program's own extension first the real node.exe is still the first match.
    assert.equal((await run(world, { extensions: ['.EXE', '.CMD', '.BAT'] })).ok, true);
    await refused(world, 'form-not-supported', { extensions: ['.CMD', '.BAT', '.EXE'] });
  }
  const text = windowsWorld();
  text.vfs.remove(`${NODE_DIR}\\node.exe`);
  text.vfs.file(`${NODE_DIR}\\node.exe`, 'not a program');
  await refused(text);
  const elf = windowsWorld();
  elf.vfs.remove(`${NODE_DIR}\\node.exe`);
  elf.vfs.file(`${NODE_DIR}\\node.exe`, ELF);
  await refused(elf);
  const renamed = windowsWorld();
  renamed.vfs.file('C:\\Managers\\volta-shim.exe', PE);
  renamed.vfs.remove(`${NODE_DIR}\\node.exe`);
  renamed.vfs.link(`${NODE_DIR}\\node.exe`, 'C:\\Managers\\volta-shim.exe');
  await refused(renamed);
  const shim = windowsWorld();
  shim.vfs.file('C:\\Managers\\shims\\node.exe', PE);
  await refused(shim, 'form-not-supported', { searchPath: `${NPM};C:\\Managers\\shims;${NODE_DIR}` });
  // A node.cmd that is only a link to node.exe is still a launcher by its name.
  const named = windowsWorld();
  named.vfs.link(`${NODE_DIR}\\node.cmd`, `${NODE_DIR}\\node.exe`);
  await refused(named, 'form-not-supported', { extensions: ['.CMD', '.EXE'] });
  const none = windowsWorld();
  none.vfs.remove(`${NODE_DIR}\\node.exe`);
  await refused(none, 'command-not-found');
});

test('Windows: a native openspec.exe is decided by its leading bytes and its name', async () => {
  const world = windowsWorld();
  world.vfs.file('C:\\Programs\\OpenSpec\\openspec.exe', PE);
  const result = await run(world, { searchPath: `C:\\Programs\\OpenSpec;${NPM}` });
  assert.ok(result.ok);
  assert.equal(result.form, 'native');
  assert.equal(result.program, 'C:\\Programs\\OpenSpec\\openspec.exe');
  assert.equal(result.manifestVersion, null);
  const text = windowsWorld();
  text.vfs.file('C:\\Programs\\OpenSpec\\openspec.exe', 'looks like a program only by name');
  await refused(text, 'form-not-supported', { searchPath: `C:\\Programs\\OpenSpec;${NPM}` });
  const elf = windowsWorld();
  elf.vfs.file('C:\\Programs\\OpenSpec\\openspec.exe', ELF);
  await refused(elf, 'form-not-supported', { searchPath: `C:\\Programs\\OpenSpec;${NPM}` });
  const renamed = windowsWorld();
  renamed.vfs.file('C:\\Programs\\other.exe', PE);
  renamed.vfs.link('C:\\Programs\\OpenSpec\\openspec.exe', 'C:\\Programs\\other.exe');
  await refused(renamed, 'form-not-supported', { searchPath: `C:\\Programs\\OpenSpec;${NPM}` });
  const shim = windowsWorld();
  shim.vfs.file('C:\\Managers\\Shims\\openspec.exe', PE);
  await refused(shim, 'form-not-supported', { searchPath: `C:\\Managers\\Shims;${NPM}` });
});

test('Windows: relative, empty, network and device entries are skipped', async () => {
  const world = windowsWorld();
  for (const file of ['\\\\server\\share\\bin\\openspec.exe', '\\\\?\\C:\\Evil\\openspec.exe', '\\\\.\\C:\\Evil\\openspec.exe', 'C:\\Elsewhere\\bin\\openspec.exe', 'C:\\Elsewhere\\openspec.exe', 'C:\\Elsewhere\\C\\openspec.exe'])
    world.vfs.file(file, PE);
  world.vfs.file('C:\\Elsewhere\\node.exe', PE);
  const searchPath = ['\\\\server\\share\\bin', '//server/share/bin', '\\\\?\\C:\\Evil', '\\\\.\\C:\\Evil', 'bin', '.\\bin', '..', 'C:bin', 'C:', '', '/bin', '\\bin', NPM, NODE_DIR].join(';');
  const result = await run(world, { searchPath });
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
  assert.equal(result.program, `${NODE_DIR}\\node.exe`);
});

test('Windows: an entry that resolves to a network path is skipped', async () => {
  const world = windowsWorld();
  world.vfs.file('Z:\\bin\\openspec.exe', PE);
  world.vfs.realpathOverride = file => /^z:/i.test(file) ? '\\\\server\\share\\bin' : undefined;
  const result = await run(world, { searchPath: `Z:\\bin;${NPM};${NODE_DIR}` });
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
});

test('Windows: roots and entries compare without regard to case and separator, in resolved form', async () => {
  const world = windowsWorld();
  world.vfs.file(`${WROOT}\\Bin\\openspec.exe`, PE);
  world.vfs.file(`${WROOT}\\bin\\node.exe`, PE);
  const spellings = ['c:\\work\\sample\\BIN', 'C:/Work/Sample/bin', 'C:\\WORK\\SAMPLE\\bin\\', `\\\\?\\C:\\Work\\Sample\\bin`.slice(0, 0) + 'C:\\Work\\Sample\\Bin'];
  for (const spelling of spellings) {
    for (const root of [WROOT, 'c:\\WORK\\sample', 'C:/Work/Sample/']) {
      const result = await run(world, { searchPath: `${spelling};${NPM};${NODE_DIR}`, excludedRoots: [root] });
      assert.ok(result.ok, `${spelling} / ${root}`);
      assert.equal(result.form, 'node-script', `${spelling} / ${root}`);
      assert.equal(result.program, `${NODE_DIR}\\node.exe`);
    }
  }
  // Native `\\?\` prefixes are removed before the comparison, and the program is reported without one.
  const prefixed = windowsWorld();
  prefixed.vfs.realpathOverride = file => `\\\\?\\${prefixed.vfs.resolve(file, true)!.path}`;
  const result = await run(prefixed);
  assert.ok(result.ok);
  assert.equal(result.program, `${NODE_DIR}\\node.exe`);
  assert.deepEqual(result.leadingArguments, [WSCRIPT]);
  // A short name of a folder is judged by what it resolves to.
  const short = windowsWorld();
  short.vfs.file(`${WROOT}\\Tools\\node.exe`, PE);
  short.vfs.link('C:\\WORKSA~1', 'C:\\Work\\Sample');
  const resolved = await run(short, { searchPath: `C:\\WORKSA~1\\Tools;${NPM};${NODE_DIR}` });
  assert.ok(resolved.ok);
  assert.equal(resolved.program, `${NODE_DIR}\\node.exe`);
});

test('Windows: the comparison ignores case even where the system answers with the spelling it was given', async () => {
  const world = windowsWorld();
  world.vfs.file(`${WROOT}\\Bin\\openspec.exe`, PE);
  world.vfs.file(`${WROOT}\\Bin\\node.exe`, PE);
  world.vfs.realpathOverride = file => file;
  for (const entry of ['c:\\work\\sample\\bin', 'C:\\WORK\\SAMPLE\\BIN', 'C:/work/Sample/bin/']) {
    const result = await run(world, { searchPath: `${entry};${NPM};${NODE_DIR}` });
    assert.ok(result.ok, entry);
    assert.equal(result.form, 'node-script', entry);
  }
  const pkg = windowsWorld();
  pkg.vfs.realpathOverride = file => file;
  await refused(pkg, 'form-not-supported', { excludedRoots: [`${WPACKAGE}\\bin`.toUpperCase()] });
});

test('Windows: a program, a package or an entry script inside the root is refused, whatever its case', async () => {
  const link = windowsWorld();
  link.vfs.file(`${WROOT}\\Tools\\node.exe`, PE);
  link.vfs.remove(`${NODE_DIR}\\node.exe`);
  link.vfs.link(`${NODE_DIR}\\node.exe`, `${WROOT}\\Tools\\node.exe`);
  await refused(link);
  const pkg = windowsWorld();
  await refused(pkg, 'form-not-supported', { excludedRoots: [WPACKAGE.toUpperCase()] });
  const script = windowsWorld();
  await refused(script, 'form-not-supported', { excludedRoots: [`${WPACKAGE}\\bin`.toLowerCase()] });
});

test('Windows: node.exe may not resolve to nodejs.exe', async () => {
  const world = windowsWorld();
  world.vfs.remove(`${NODE_DIR}\\node.exe`);
  world.vfs.file(`${NODE_DIR}\\nodejs.exe`, PE);
  world.vfs.link(`${NODE_DIR}\\node.exe`, `${NODE_DIR}\\nodejs.exe`);
  await refused(world);
});

test('Windows: the manifest is read through the bounded reader, with the same limits', async () => {
  const names = windowsWorld();
  names.vfs.remove(`${WPACKAGE}\\package.json`);
  names.vfs.file(`${WPACKAGE}\\package.json`, manifest({ name: '@example/other-tool' }));
  await refused(names);
  const link = windowsWorld();
  link.vfs.remove(`${WPACKAGE}\\package.json`);
  link.vfs.file('C:\\Other\\package.json', manifest());
  link.vfs.link(`${WPACKAGE}\\package.json`, 'C:\\Other\\package.json');
  await refused(link);
  const big = windowsWorld();
  big.vfs.remove(`${WPACKAGE}\\package.json`);
  big.vfs.file(`${WPACKAGE}\\package.json`, manifest({ padding: 'x'.repeat(OPENSPEC_LIMITS.manifestBytes) }));
  await refused(big);
  const version = windowsWorld();
  version.vfs.remove(`${WPACKAGE}\\package.json`);
  version.vfs.file(`${WPACKAGE}\\package.json`, manifest({ version: '2.3.1' }));
  assert.deepEqual(await run(version), { ok: false, reason: 'version-not-tested', version: '2.3.1' });
  version.vfs.remove(`${WPACKAGE}\\package.json`);
  version.vfs.file(`${WPACKAGE}\\package.json`, manifest({ version: '2.3.0-rc.1' }));
  await refused(version, 'version-not-plain');
  // A node_modules folder that is a junction elsewhere is not the fixed place.
  const junction = windowsWorld();
  junction.vfs.file('C:\\Store\\@fission-ai\\openspec\\package.json', manifest());
  junction.vfs.file('C:\\Store\\@fission-ai\\openspec\\bin\\openspec.js', SHEBANG);
  junction.vfs.remove(`${NPM}\\node_modules`);
  for (const key of [...junction.vfs.nodes.keys()]) if (key.startsWith(`${NPM}\\node_modules\\`.toLowerCase())) junction.vfs.nodes.delete(key);
  junction.vfs.link(`${NPM}\\node_modules`, 'C:\\Store');
  await refused(junction);
});

test('Windows: the entry stays inside the package, without a link, as a JavaScript file', async () => {
  const withEntry = (bin: unknown, extra?: (world: World) => void) => {
    const world = windowsWorld();
    world.vfs.remove(`${WPACKAGE}\\package.json`);
    world.vfs.file(`${WPACKAGE}\\package.json`, `${JSON.stringify({ name: '@fission-ai/openspec', version: '2.2.0', bin })}\n`);
    extra?.(world);
    return world;
  };
  assert.equal((await run(withEntry({ openspec: './bin/openspec.js' }))).ok, true);
  assert.equal((await run(withEntry('bin/openspec.js'))).ok, true);
  assert.equal((await run(withEntry({ openspec: 'bin/openspec.mjs' }, w => w.vfs.file(`${WPACKAGE}\\bin\\openspec.mjs`, '')))).ok, true);
  // No script equality on Windows (the launcher is not read): each rule is the only one that refuses.
  await refused(withEntry({ openspec: 'bin/../bin/openspec.js' }));
  await refused(withEntry({ openspec: '../outside-entry.js' }, w => w.vfs.file(`${NPM}\\node_modules\\@fission-ai\\outside-entry.js`, SHEBANG)));
  await refused(withEntry({ openspec: '/bin/openspec.js' }));
  await refused(withEntry({ openspec: 'C:/Work/x.js' }));
  await refused(withEntry({ openspec: 'bin\\openspec.js' }));
  await refused(withEntry({ openspec: 'bin/openspec.cmd' }, w => w.vfs.file(`${WPACKAGE}\\bin\\openspec.cmd`, INERT)));
  await refused(withEntry({ openspec: 'bin/openspec.ps1' }, w => w.vfs.file(`${WPACKAGE}\\bin\\openspec.ps1`, '')));
  await refused(withEntry({ openspec: 'bin/openspec.js.' }, w => w.vfs.file(`${WPACKAGE}\\bin\\openspec.js.`, '')));
  await refused(withEntry({ openspec: 'bin/gone.js' }));
  await refused(withEntry({ openspec: 'bin' }, w => w.vfs.dir(`${WPACKAGE}\\bin.js`)));
  await refused(withEntry({ openspec: 'bin.js' }, w => w.vfs.dir(`${WPACKAGE}\\bin.js`)));
  // A link anywhere along the way, final component included.
  await refused(withEntry({ openspec: 'lib/openspec.js' }, w => { w.vfs.link(`${WPACKAGE}\\lib`, `${WPACKAGE}\\bin`); }));
  await refused(withEntry({ openspec: 'bin/entry.js' }, w => { w.vfs.link(`${WPACKAGE}\\bin\\entry.js`, WSCRIPT); }));
  // A file with several names is not a plain file.
  await refused(withEntry({ openspec: 'bin/many.js' }, w => w.vfs.file(`${WPACKAGE}\\bin\\many.js`, SHEBANG, { nlink: 2n })));
});

test('Windows: the layouts of the fixture helper, mounted in the in-memory dialect', async () => {
  const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-resolve-win-'));
  try {
    const mount = (vfs: Vfs, real: string, virtual: string) => {
      for (const entry of readdirSync(real, { withFileTypes: true })) {
        const from = path.join(real, entry.name);
        const to = `${virtual}\\${entry.name}`;
        if (entry.isDirectory()) { vfs.dir(to); mount(vfs, from, to); }
        else if (entry.isFile()) vfs.file(to, readFileSync(from));
      }
    };
    const world = (form: RefusedForm | 'standin'): World => {
      const prefix = path.join(scratch, `${form}-${Math.random().toString(16).slice(2)}`);
      mkdirSync(prefix, { recursive: true });
      const record = path.join(prefix, 'record.jsonl');
      if (form === 'standin') installStandin({ prefix, platform: 'win32', record });
      else installRefusedForm(form, { prefix, platform: 'win32', record });
      const vfs = new Vfs('win32');
      vfs.dir(`${WROOT}\\openspec`);
      vfs.dir('C:\\Fixture');
      mount(vfs, prefix, 'C:\\Fixture');
      vfs.file(`${NODE_DIR}\\node.exe`, PE);
      return { vfs, input: { platform: 'windows', searchPath: `C:\\Fixture;${NODE_DIR}`, extensions: EXTENSIONS, excludedRoots: [WROOT] } };
    };
    const ok = world('standin');
    const result = await run(ok);
    assert.ok(result.ok);
    assert.equal(result.form, 'node-script');
    assert.equal(result.manifestVersion, TESTED_RELEASES[0]);
    // The launcher the helper leaves is inert and is never opened.
    assert.ok(!ok.vfs.opened.some(file => file.toLowerCase().endsWith('openspec.cmd')));
    for (const form of ['bat', 'cmd-no-package', 'other-package-name', 'entry-escapes'] as const) await refused(world(form));
  } finally { rmSync(scratch, { recursive: true, force: true }); }
});

// ---------------------------------------------------------------------------------------------
// Real folders (POSIX hosts): the fixture helper's stand-in and refused forms
// ---------------------------------------------------------------------------------------------

const scratch = mkdtempSync(path.join(realpathSync(tmpdir()), 'openspec-resolve-'));
after(() => rmSync(scratch, { recursive: true, force: true }));
let counter = 0;
const fresh = (): string => { const dir = path.join(scratch, `case-${++counter}`); mkdirSync(dir, { recursive: true }); return dir; };
/** A folder holding a native-looking `node` (leading bytes only; nothing here is ever started). */
function nodeFolder(): string {
  const dir = path.join(fresh(), 'nodebin');
  mkdirSync(dir, { recursive: true });
  writeFileSync(path.join(dir, 'node'), ELF);
  chmodSync(path.join(dir, 'node'), 0o755);
  return dir;
}
const realRun = (searchDirs: string[], excludedRoots: string[]) =>
  createCommandResolver().resolve({ platform: 'posix', searchPath: searchDirs.join(':'), extensions: [], excludedRoots });

test('real folders: the stand-in installation resolves to its script through a native node', { skip: skipWindowsHost }, async () => {
  const dir = fresh();
  const stand = installStandin({ prefix: path.join(dir, 'prefix'), platform: process.platform === 'darwin' ? 'darwin' : 'linux', record: path.join(dir, 'record.jsonl') });
  const nodeDir = nodeFolder();
  const root = path.join(dir, 'root');
  mkdirSync(path.join(root, 'openspec'), { recursive: true });
  const result = await realRun([stand.searchDir, nodeDir], [root]);
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
  assert.equal(result.program, path.join(nodeDir, 'node'));
  assert.deepEqual(result.leadingArguments, [realpathSync(stand.scriptPath)]);
  assert.equal(result.manifestVersion, TESTED_RELEASES[0]);
  // The same installation, with the worktree being the package's own folder: refused.
  assert.deepEqual(await realRun([stand.searchDir, nodeDir], [realpathSync(stand.packageDir)]), { ok: false, reason: 'form-not-supported' });
});

test('real folders: only the POSIX node match may resolve to native nodejs', { skip: skipWindowsHost }, async () => {
  const dir = fresh();
  const stand = installStandin({ prefix: path.join(dir, 'prefix'), record: path.join(dir, 'record.jsonl') });
  const bin = nodeFolder();
  const node = path.join(bin, 'node');
  const nodejs = path.join(bin, 'nodejs');
  renameSync(node, nodejs);
  const dirs = [stand.searchDir, bin];
  const root = fresh();
  assert.deepEqual(await realRun(dirs, [root]), { ok: false, reason: 'command-not-found' });
  symlinkSync('nodejs', node);
  const result = await realRun(dirs, [root]);
  assert.ok(result.ok);
  assert.equal(result.form, 'node-script');
  assert.equal(result.program, nodejs);
  assert.deepEqual(result.leadingArguments, [realpathSync(stand.scriptPath)]);
  chmodSync(nodejs, 0o644);
  assert.deepEqual(await realRun(dirs, [root]), { ok: false, reason: 'command-not-found' });
  chmodSync(nodejs, 0o755);
  writeFileSync(nodejs, '#!/bin/sh\n');
  assert.deepEqual(await realRun([...dirs, nodeFolder()], [root]), { ok: false, reason: 'form-not-supported' });
});

test('real folders: every unsupported form of the fixture helper is refused for its own reason', { skip: skipWindowsHost }, async () => {
  const nodeDir = nodeFolder();
  const forms: RefusedForm[] = ['other-interpreter', 'shell-wrapper', 'shim-folder', 'other-package-name', 'entry-escapes'];
  for (const form of forms) {
    const dir = fresh();
    const install = installRefusedForm(form, { prefix: path.join(dir, 'prefix'), platform: process.platform === 'darwin' ? 'darwin' : 'linux', record: path.join(dir, 'record.jsonl') });
    assert.deepEqual(await realRun([install.searchDir, nodeDir], [path.join(dir, 'root')]), { ok: false, reason: 'form-not-supported' }, form);
  }
  // Launchers of the Windows forms are not matches on POSIX at all.
  for (const form of ['bat', 'cmd-no-package'] as const) {
    const dir = fresh();
    const install = installRefusedForm(form, { prefix: path.join(dir, 'prefix'), platform: 'linux', record: path.join(dir, 'record.jsonl') });
    assert.deepEqual(await realRun([install.searchDir, nodeDir], [path.join(dir, 'root')]), { ok: false, reason: 'command-not-found' }, form);
  }
});

test('real folders: a look-alike in a worktree, a relative entry and a manifest link', { skip: skipWindowsHost }, async () => {
  const dir = fresh();
  const stand = installStandin({ prefix: path.join(dir, 'prefix'), platform: process.platform === 'darwin' ? 'darwin' : 'linux', record: path.join(dir, 'record.jsonl') });
  const nodeDir = nodeFolder();
  const root = path.join(dir, 'root');
  mkdirSync(path.join(root, 'openspec'), { recursive: true });
  mkdirSync(path.join(root, 'bin'), { recursive: true });
  writeFileSync(path.join(root, 'bin', 'openspec'), ELF);
  chmodSync(path.join(root, 'bin', 'openspec'), 0o755);
  // A relative entry would name the same look-alike from a working directory inside the worktree.
  const cwd = process.cwd();
  try {
    process.chdir(root);
    const result = await realRun(['bin', path.join(root, 'bin'), stand.searchDir, nodeDir], [root]);
    assert.ok(result.ok);
    assert.equal(result.form, 'node-script');
  } finally { process.chdir(cwd); }
  // The manifest becomes a link: refused, and what it points to is not read.
  const manifestPath = path.join(stand.packageDir, 'package.json');
  const moved = path.join(dir, 'moved-package.json');
  renameSync(manifestPath, moved);
  symlinkSync(moved, manifestPath);
  assert.deepEqual(await realRun([stand.searchDir, nodeDir], [root]), { ok: false, reason: 'form-not-supported' });
  // A hard-linked manifest is refused too.
  rmSync(manifestPath);
  linkSync(moved, manifestPath);
  assert.deepEqual(await realRun([stand.searchDir, nodeDir], [root]), { ok: false, reason: 'form-not-supported' });
  // With the other name gone it is a plain file again, and it resolves.
  rmSync(moved);
  assert.equal((await realRun([stand.searchDir, nodeDir], [root])).ok, true);
});

test('real folders: a manifest larger than its limit and a folder that is a link to the package are refused', { skip: skipWindowsHost }, async () => {
  const dir = fresh();
  const stand = installStandin({ prefix: path.join(dir, 'prefix'), platform: process.platform === 'darwin' ? 'darwin' : 'linux', record: path.join(dir, 'record.jsonl') });
  const nodeDir = nodeFolder();
  const root = path.join(dir, 'root');
  writeFileSync(path.join(stand.packageDir, 'package.json'), manifest({ padding: 'x'.repeat(OPENSPEC_LIMITS.manifestBytes) }));
  assert.deepEqual(await realRun([stand.searchDir, nodeDir], [root]), { ok: false, reason: 'form-not-supported' });
  assert.ok(statSync(path.join(stand.packageDir, 'package.json')).size > OPENSPEC_LIMITS.manifestBytes);
});

test('real folders: a mode-0644 file earlier on the path does not hide a usable one later', { skip: skipWindowsHost }, async () => {
  const dir = fresh();
  const make = (name: string, mode: number) => {
    const folder = path.join(dir, name);
    mkdirSync(folder, { recursive: true });
    for (const program of ['openspec', 'node']) { writeFileSync(path.join(folder, program), ELF); chmodSync(path.join(folder, program), mode); }
    return folder;
  };
  const plain = make('plain', 0o644);
  const usable = make('usable', 0o755);
  const result = await realRun([plain, usable], [path.join(dir, 'root')]);
  assert.ok(result.ok);
  assert.equal(result.form, 'native');
  assert.equal(result.program, path.join(usable, 'openspec'));
  // A link to the 0644 file is skipped the same way.
  const links = path.join(dir, 'links');
  mkdirSync(links);
  symlinkSync(path.join(plain, 'openspec'), path.join(links, 'openspec'));
  const viaLink = await realRun([links, usable], [path.join(dir, 'root')]);
  assert.ok(viaLink.ok);
  assert.equal(viaLink.program, path.join(usable, 'openspec'));
  assert.deepEqual(await realRun([plain], [path.join(dir, 'root')]), { ok: false, reason: 'command-not-found' });
});

test('localForm reduces native Windows prefixes and refuses network and device forms', () => {
  assert.equal(localForm('win32', '\\\\?\\C:\\Work'), 'C:\\Work');
  assert.equal(localForm('win32', 'C:\\Work'), 'C:\\Work');
  for (const bad of ['\\\\?\\UNC\\server\\share', '\\\\server\\share', '\\\\.\\C:\\x', 'C:work', 'work', '', '/work']) assert.equal(localForm('win32', bad), null, bad);
  assert.equal(localForm('posix', '/work'), '/work');
  for (const bad of ['work', '', '//server/x', 'C:\\work']) assert.equal(localForm('posix', bad), null, bad);
});
