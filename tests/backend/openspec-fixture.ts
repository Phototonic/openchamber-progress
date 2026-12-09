/**
 * Fixture helper for the OpenSpec reading tests.
 *
 * It owns everything that cannot be committed as plain files: copying a corpus
 * root to a temporary folder with fixed times, runtime-only conditions
 * (unreadable file, links, a linked `openspec` entry), the layout of a global
 * npm prefix for the recording stand-in and for a lock-installed real release,
 * the run-folder arrangement for the real command, and the sanitiser and
 * checks for the pinned replies. Tests and scripts import from here; nothing
 * here belongs to the product.
 *
 * Synthetic names only. The real command is started only from a run folder
 * that holds nothing but a link to a copied root's `openspec` folder (or
 * nothing), with an explicit disposable environment.
 */
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import {
  chmodSync, cpSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, readlinkSync,
  realpathSync, rmdirSync, rmSync, symlinkSync, unlinkSync, utimesSync, writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { delimiter, dirname, isAbsolute, join, relative, resolve, sep, win32 } from 'node:path';
import { fileURLToPath } from 'node:url';

export const FIXTURE_DIR = fileURLToPath(new URL('../fixtures/openspec/', import.meta.url));
export const REAL_DIR = fileURLToPath(new URL('../fixtures/openspec-real/', import.meta.url));
export const ROOTS_DIR = join(FIXTURE_DIR, 'roots');
export const STORES_DIR = join(FIXTURE_DIR, 'stores');
export const PINS_DIR = join(FIXTURE_DIR, 'pins');
export const STANDIN_SCRIPT = join(FIXTURE_DIR, 'standin', 'openspec.js');

/** The one synthetic root every pinned file may name an absolute path under. */
export const SYNTHETIC_ROOT = '/workspace/sample';
/** Placeholders (never absolute paths) for the folders a reply names that are not the root. */
export const RUN_TOKEN = '<run>';
export const STORE_TOKEN = '<store>';
export const STORE_ALIAS_TOKEN = '<store-as-registered>';
export const INSTALL_TOKEN = '<install>';
/** Every file and folder of a copied root carries this time, so replies never vary. */
export const FIXED_MTIME = new Date('2026-01-01T00:00:00.000Z');
export const STORE_ID = 'shared-specs';
export const STANDIN_WORKDIR_FILE = 'standin-workdir.json';
export const PACKAGE_NAME = '@fission-ai/openspec';

export type Platform = 'linux' | 'darwin' | 'win32';
const hostPlatform = (): Platform => (process.platform === 'win32' ? 'win32' : process.platform === 'darwin' ? 'darwin' : 'linux');

// ---------------------------------------------------------------------------
// Corpus

/** Numeric order of plain versions (2.10.0 sorts after 2.9.0). */
export function compareVersions(a: string, b: string): number {
  const [pa, pb] = [a.split('.').map(Number), b.split('.').map(Number)];
  return pa[0] - pb[0] || pa[1] - pb[1] || pa[2] - pb[2];
}

export function testedReleases(): string[] {
  return readdirSync(REAL_DIR).filter((name) => /^\d+\.\d+\.\d+$/.test(name)).sort(compareVersions);
}

export function corpusRootNames(): string[] {
  return readdirSync(ROOTS_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort();
}

export type Condition =
  | { kind: 'unreadable'; file: string }
  | { kind: 'oversized'; file: string; bytes?: number }
  | { kind: 'non-text'; file: string }
  | { kind: 'links'; change: string }
  | { kind: 'linked-openspec' };

export interface PinSet { name: string; root: string; conditions: Condition[] }

/** Root pin sets: every corpus root as is, plus the roots that are also pinned under a runtime-only condition. */
export function rootPinSets(): PinSet[] {
  const sets: PinSet[] = corpusRootNames().map((name) => ({ name, root: name, conditions: [] }));
  sets.push({
    name: 'custom-schema+unreadable',
    root: 'custom-schema',
    conditions: [{ kind: 'unreadable', file: 'openspec/changes/add-export/tasks/02-interface.md' }],
  });
  return sets;
}

export interface RootCopy {
  /** The copied root (the folder that holds `openspec`). */
  root: string;
  /** The root's `openspec` entry as a path (a link when the linked-openspec condition was applied). */
  openspec: string;
  /** Resolved spelling of `root`. */
  realRoot: string;
  /** A folder next to the copy for files that must lie outside the root. */
  outside: string;
  remove(): void;
}

function walk(dir: string, visit: (path: string, isDir: boolean) => void) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) walk(full, visit);
    visit(full, entry.isDirectory());
  }
}

export function setFixedTimes(root: string) {
  walk(root, (path) => utimesSync(path, FIXED_MTIME, FIXED_MTIME));
  utimesSync(root, FIXED_MTIME, FIXED_MTIME);
}

function makeLink(target: string, path: string, directory: boolean) {
  symlinkSync(target, path, directory && process.platform === 'win32' ? 'junction' : undefined);
}

/** True when this process can create the links the conditions need (false for an unprivileged Windows user). */
export function canCreateLinks(): boolean {
  const dir = mkdtempSync(join(realpathSync(tmpdir()), 'openspec-link-probe-'));
  try {
    writeFileSync(join(dir, 'target'), 'x');
    symlinkSync(join(dir, 'target'), join(dir, 'link'));
    return true;
  } catch {
    return false;
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

/** True when a mode of zero really makes a file unreadable for this process (false for root and on Windows). */
export function canMakeUnreadable(): boolean {
  if (process.platform === 'win32' || (typeof process.getuid === 'function' && process.getuid() === 0)) return false;
  return true;
}

export function applyCondition(copy: Pick<RootCopy, 'root' | 'outside'>, condition: Condition) {
  const at = (rel: string) => join(copy.root, ...rel.split('/'));
  switch (condition.kind) {
    case 'unreadable':
      chmodSync(at(condition.file), 0o000);
      break;
    case 'oversized': {
      const bytes = condition.bytes ?? 300 * 1024;
      writeFileSync(at(condition.file), `${'Synthetic filler line for an oversized file.\n'.repeat(Math.ceil(bytes / 44))}`.slice(0, bytes));
      utimesSync(at(condition.file), FIXED_MTIME, FIXED_MTIME);
      break;
    }
    case 'non-text':
      writeFileSync(at(condition.file), Buffer.from([0x89, 0x50, 0x00, 0x01, 0x02, 0xff, 0xfe, 0x00, 0x00, 0x80]));
      utimesSync(at(condition.file), FIXED_MTIME, FIXED_MTIME);
      break;
    case 'links': {
      const change = join(copy.root, 'openspec', 'changes', condition.change);
      mkdirSync(copy.outside, { recursive: true });
      writeFileSync(join(copy.outside, 'outside-note.md'), 'Synthetic file outside the root.\n');
      makeLink(join(change, 'proposal.md'), join(change, 'linked-note.md'), false);
      makeLink(join(change, 'specs'), join(change, 'linked-specs'), true);
      makeLink(join(copy.outside, 'outside-note.md'), join(change, 'outside-note.md'), false);
      makeLink(join(change, 'missing.md'), join(change, 'dangling-note.md'), false);
      break;
    }
    case 'linked-openspec': {
      const target = join(copy.outside, 'linked-openspec-target');
      mkdirSync(copy.outside, { recursive: true });
      cpSync(join(copy.root, 'openspec'), target, { recursive: true });
      rmSync(join(copy.root, 'openspec'), { recursive: true });
      makeLink(target, join(copy.root, 'openspec'), true);
      break;
    }
  }
}

/**
 * Copies a corpus root (or a store) to a new folder under `parent` with fixed times and applies runtime-only
 * conditions. `source` is a corpus root name, or an absolute folder.
 */
export function copyRoot(source: string, parent: string, conditions: readonly Condition[] = [], name?: string): RootCopy {
  const from = isAbsolute(source) ? source : join(ROOTS_DIR, source);
  const folder = join(parent, name ?? from.split(sep).at(-1)!);
  mkdirSync(parent, { recursive: true });
  cpSync(from, folder, { recursive: true, verbatimSymlinks: true });
  setFixedTimes(folder);
  const copy = { root: folder, outside: `${folder}-outside` };
  for (const condition of conditions) applyCondition(copy, condition);
  return {
    root: folder,
    openspec: join(folder, 'openspec'),
    realRoot: realpathSync(folder),
    outside: copy.outside,
    remove() {
      for (const base of [folder, copy.outside]) {
        if (!existsSync(base)) continue;
        walk(base, (path, isDir) => { if (isDir) try { chmodSync(path, 0o755); } catch { /* ignore */ } else try { chmodSync(path, 0o644); } catch { /* ignore */ } });
        rmSync(base, { recursive: true, force: true });
      }
    },
  };
}

export type SnapshotEntry = string;
/** Type, size, time and content digest of every entry below a root, never following links. */
export function snapshotTree(root: string): Map<string, SnapshotEntry> {
  const out = new Map<string, SnapshotEntry>();
  const visit = (dir: string) => {
    for (const entry of readdirSync(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name);
      const stat = lstatSync(full);
      const key = relative(root, full).split(sep).join('/');
      if (stat.isSymbolicLink()) out.set(key, `link:${readlinkSync(full)}`);
      else if (stat.isDirectory()) { out.set(key, `dir:${stat.mtimeMs}`); visit(full); }
      else {
        let digest = 'unreadable';
        try { digest = createHash('sha256').update(readFileSync(full)).digest('hex'); } catch { /* keep marker */ }
        out.set(key, `file:${stat.size}:${stat.mtimeMs}:${digest}`);
      }
    }
  };
  visit(root);
  return out;
}

/**
 * Digest of a committed source tree (names and contents, line endings normalised) and of the conditions applied to
 * it at run time. Written beside each pin set and asserted offline, so a corpus edit without a regeneration fails.
 */
export function treeDigest(dir: string, conditions: readonly Condition[] = []): string {
  const hash = createHash('sha256');
  const visit = (current: string) => {
    for (const entry of readdirSync(current, { withFileTypes: true }).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
      const full = join(current, entry.name);
      const key = relative(dir, full).split(sep).join('/');
      if (entry.isDirectory()) { hash.update(`dir ${key}\n`); visit(full); }
      else hash.update(`file ${key} ${createHash('sha256').update(readFileSync(full, 'utf8').replace(/\r\n/g, '\n')).digest('hex')}\n`);
    }
  };
  visit(dir);
  hash.update(`conditions ${JSON.stringify(conditions)}\n`);
  return hash.digest('hex');
}

export const TREE_DIGEST_FILE = 'tree.digest';

/** Where the source of each root pin set and of the store set lives, with the conditions applied to it. */
export function pinSetSource(set: string): { dir: string; conditions: Condition[] } | undefined {
  const root = rootPinSets().find((candidate) => candidate.name === set);
  if (root) return { dir: join(ROOTS_DIR, root.root), conditions: root.conditions };
  if (set === `store-${STORE_ID}`) return { dir: join(STORES_DIR, STORE_ID), conditions: [] };
  return undefined;
}

// ---------------------------------------------------------------------------
// Run folders for fixture runs (the product's own run-folder module is separate)

export interface FixtureRunFolder { dir: string; remove(): void }

/** A new folder that holds one link named `openspec` to `target`, or nothing. Removal never recurses. */
export function makeRunFolder(parent: string, target?: string): FixtureRunFolder {
  mkdirSync(parent, { recursive: true });
  const dir = mkdtempSync(join(parent, 'run-'));
  if (target) makeLink(target, join(dir, 'openspec'), true);
  return {
    dir,
    remove() {
      if (target) {
        if (!lstatSync(join(dir, 'openspec')).isSymbolicLink()) throw new Error('Run folder entry is not the link that was created');
        // Directory-entry removal, never a recursive delete: a junction must not be followed.
        if (process.platform === 'win32') rmdirSync(join(dir, 'openspec')); else unlinkSync(join(dir, 'openspec'));
      }
      rmdirSync(dir);
    },
  };
}

// ---------------------------------------------------------------------------
// Global npm prefix layout

export interface PrefixLayout {
  prefix: string;
  platform: Platform;
  /** Folder that `npm ci` runs in: holds package.json, the lock file and `node_modules`. */
  installDir: string;
  nodeModules: string;
  packageDir: string;
  /** The file a search-path lookup of `openspec` finds (`bin/openspec` link or `openspec.cmd`). */
  command: string;
  /** Folder to put on the search path. */
  searchDir: string;
}

export function prefixLayout(prefix: string, platform: Platform = hostPlatform()): PrefixLayout {
  const win = platform === 'win32';
  const installDir = win ? prefix : join(prefix, 'lib');
  const nodeModules = join(installDir, 'node_modules');
  return {
    prefix, platform, installDir, nodeModules,
    packageDir: join(nodeModules, '@fission-ai', 'openspec'),
    command: win ? join(prefix, 'openspec.cmd') : join(prefix, 'bin', 'openspec'),
    searchDir: win ? prefix : join(prefix, 'bin'),
  };
}

export const INERT_CMD = '@ECHO off\r\nREM Inert fixture launcher. It is never read or run by the service.\r\nEXIT /B 1\r\n';

/** The launcher a global npm install leaves: a relative link on Linux and macOS, an inert `.cmd` beside `node_modules` on Windows. */
export function writeLauncher(layout: PrefixLayout, entry = 'bin/openspec.js') {
  if (layout.platform === 'win32') {
    writeFileSync(layout.command, INERT_CMD);
    return;
  }
  mkdirSync(dirname(layout.command), { recursive: true });
  const target = relative(dirname(layout.command), join(layout.packageDir, ...entry.split('/'))).split(sep).join('/');
  symlinkSync(target, layout.command);
}

export type StandinVariant = 'normal' | 'hang' | 'child' | 'partial-then-hang' | 'overflow' | 'stderr-flood' | 'fail' | 'error-json' | 'link-form' | 'loads-workdir-file';
export const STANDIN_VARIANTS: readonly StandinVariant[] = ['normal', 'hang', 'child', 'partial-then-hang', 'overflow', 'stderr-flood', 'fail', 'error-json', 'link-form', 'loads-workdir-file'];

export interface StandinOptions {
  prefix: string;
  platform?: Platform;
  /** Release whose pins are replayed. */
  release?: string;
  variant?: StandinVariant;
  /** What the command reports as its version (default: the release). */
  reportedVersion?: string;
  /** What the package manifest says (default: the release). */
  packageVersion?: string;
  /** Appended with one JSON line per invocation. */
  record: string;
  /** Resolved copied root -> pin set name. */
  roots?: Record<string, string>;
  /** Store id -> resolved store root. */
  stores?: Record<string, string>;
  pinsDir?: string;
  overflowBytes?: number;
  /** The `child` variant's child: `ignore` (default) or `inherit`, which holds the output pipes after the parent is gone. */
  childStdio?: 'inherit' | 'ignore';
  /** Bytes the `stderr-flood` variant writes to error output before its normal reply (default 4 MiB). */
  floodBytes?: number;
  errorExit?: number;
  /** Path separator the replayed paths use (default: the running system's). A Linux test can force a backslash. */
  separator?: string;
  /** Manifest overrides, for the refused-package cases. */
  manifest?: Record<string, unknown>;
}

export interface StandinInstall extends PrefixLayout {
  scriptPath: string;
  configPath: string;
  record: string;
}

/** Lays the stand-in out as a global npm installation of `@fission-ai/openspec`, with real files and no link inside the package. */
export function installStandin(options: StandinOptions): StandinInstall {
  const layout = prefixLayout(options.prefix, options.platform);
  const release = options.release ?? testedReleases()[0];
  const binDir = join(layout.packageDir, 'bin');
  mkdirSync(binDir, { recursive: true });
  const scriptPath = join(binDir, 'openspec.js');
  writeFileSync(scriptPath, readFileSync(STANDIN_SCRIPT));
  if (layout.platform !== 'win32') chmodSync(scriptPath, 0o755);
  writeFileSync(join(layout.packageDir, 'package.json'), `${JSON.stringify({
    name: PACKAGE_NAME,
    version: options.packageVersion ?? release,
    bin: { openspec: './bin/openspec.js' },
    ...options.manifest,
  }, null, 2)}\n`);
  const configPath = join(binDir, 'standin-config.json');
  writeFileSync(configPath, `${JSON.stringify({
    variant: options.variant ?? 'normal',
    reportedVersion: options.reportedVersion ?? release,
    record: options.record,
    pinsDir: options.pinsDir ?? join(PINS_DIR, release),
    roots: options.roots ?? {},
    stores: Object.fromEntries(Object.entries(options.stores ?? {}).map(([id, root]) => [id, { root }])),
    overflowBytes: options.overflowBytes,
    childStdio: options.childStdio,
    floodBytes: options.floodBytes,
    errorExit: options.errorExit,
    separator: options.separator,
  }, null, 2)}\n`);
  writeLauncher(layout);
  return { ...layout, scriptPath, configPath, record: options.record };
}

export type RefusedForm =
  | 'other-interpreter' | 'shell-wrapper' | 'shim-folder' | 'bat' | 'cmd-no-package' | 'other-package-name' | 'entry-escapes';
export const REFUSED_FORMS: readonly RefusedForm[] = ['other-interpreter', 'shell-wrapper', 'shim-folder', 'bat', 'cmd-no-package', 'other-package-name', 'entry-escapes'];

export interface RefusedInstall { form: RefusedForm; prefix: string; platform: Platform; command: string; searchDir: string }

/** Lays out one unsupported form. The file a search-path lookup finds is `command`. */
export function installRefusedForm(form: RefusedForm, options: { prefix: string; platform?: Platform; record: string }): RefusedInstall {
  const platform = options.platform ?? hostPlatform();
  const win = platform === 'win32';
  const base = { prefix: options.prefix, platform, record: options.record };
  const write = (path: string, text: string, mode?: number) => {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, text);
    if (mode !== undefined && !win) chmodSync(path, mode);
  };
  const done = (command: string): RefusedInstall => ({ form, prefix: options.prefix, platform, command, searchDir: dirname(command) });
  switch (form) {
    case 'other-interpreter': {
      const command = join(options.prefix, 'bin', 'openspec');
      write(command, '#!/usr/bin/env python3\nprint("Synthetic script for another interpreter")\n', 0o755);
      return done(command);
    }
    case 'shell-wrapper': {
      const stand = installStandin({ ...base, platform: 'linux' });
      rmSync(stand.command);
      const command = join(options.prefix, 'bin', 'openspec');
      write(command, '#!/bin/sh\nexec node "$(dirname "$0")/../lib/node_modules/@fission-ai/openspec/bin/openspec.js" "$@"\n', 0o755);
      return done(command);
    }
    case 'shim-folder': {
      const command = join(options.prefix, 'shims', 'openspec');
      write(command, '#!/bin/sh\nexec synthetic-version-manager exec openspec -- "$@"\n', 0o755);
      return done(command);
    }
    case 'bat': {
      const command = join(options.prefix, 'openspec.bat');
      write(command, INERT_CMD, 0o755);
      return done(command);
    }
    case 'cmd-no-package': {
      const command = join(options.prefix, 'openspec.cmd');
      write(command, INERT_CMD, 0o755);
      return done(command);
    }
    case 'other-package-name': {
      const stand = installStandin({ ...base, platform, manifest: { name: '@example/other-tool' } });
      return done(stand.command);
    }
    case 'entry-escapes': {
      const stand = installStandin({ ...base, platform, manifest: { bin: { openspec: '../outside-entry.js' } } });
      write(join(stand.packageDir, '..', 'outside-entry.js'), '#!/usr/bin/env node\nconsole.log("outside");\n', 0o755);
      return done(stand.command);
    }
  }
}

// ---------------------------------------------------------------------------
// Real releases (installed only by the regeneration script and by CI, never by a test)

export interface InstallOptions {
  version: string;
  prefix: string;
  platform?: Platform;
  /** Command and leading arguments that start npm. Default: `npm` found on the search path. */
  npm?: string[];
  /** Scratch folder for the disposable npm home and cache. */
  scratch: string;
}

export function disposableNpmEnv(scratch: string, nodeDir = dirname(process.execPath)): Record<string, string> {
  const home = join(scratch, 'npm-home');
  mkdirSync(home, { recursive: true });
  const env: Record<string, string> = {
    HOME: home, USERPROFILE: home, APPDATA: join(home, 'appdata'), LOCALAPPDATA: join(home, 'localappdata'),
    PATH: [nodeDir, ...(process.platform === 'win32' ? [] : ['/usr/bin', '/bin'])].join(delimiter),
    npm_config_cache: join(scratch, 'npm-cache'),
    npm_config_userconfig: join(home, 'npmrc'),
    npm_config_globalconfig: join(home, 'npmrc-global'),
    npm_config_update_notifier: 'false',
    npm_config_fund: 'false',
    npm_config_audit: 'false',
  };
  if (process.env.SystemRoot) env.SystemRoot = process.env.SystemRoot;
  return env;
}

/** `npm ci --ignore-scripts` from the committed lock files into a global-npm-shaped prefix, then the launcher. */
export function installRelease(options: InstallOptions): PrefixLayout {
  if ((options.platform ?? hostPlatform()) === 'win32' && !options.npm?.length) {
    throw new Error('On Windows installRelease needs an explicit npm argv, for example [process.execPath, <path to npm-cli.js>]: npm.cmd cannot be started without a shell.');
  }
  const layout = prefixLayout(options.prefix, options.platform);
  mkdirSync(layout.installDir, { recursive: true });
  for (const file of ['package.json', 'package-lock.json']) cpSync(join(REAL_DIR, options.version, file), join(layout.installDir, file));
  const [command, ...lead] = options.npm ?? ['npm'];
  const result = spawnSync(command, [...lead, 'ci', '--ignore-scripts', '--no-audit', '--no-fund'], {
    cwd: layout.installDir, env: disposableNpmEnv(options.scratch), encoding: 'utf8', shell: false, timeout: 300_000,
  });
  if (result.status !== 0) throw new Error(`npm ci failed for ${options.version}: ${result.stderr || result.error?.message}`);
  const manifest = JSON.parse(readFileSync(join(layout.packageDir, 'package.json'), 'utf8')) as { name: string; version: string; bin: { openspec: string } };
  if (manifest.name !== PACKAGE_NAME || manifest.version !== options.version) throw new Error(`Installed ${manifest.name}@${manifest.version}, expected ${options.version}`);
  const linked = readdirSync(layout.packageDir, { recursive: true, encoding: 'utf8' }).filter((entry) => lstatSync(join(layout.packageDir, entry)).isSymbolicLink());
  if (linked.length) throw new Error(`A link inside the installed package: ${linked.join(', ')}`);
  writeLauncher(layout, manifest.bin.openspec.replace(/^\.\//, ''));
  return layout;
}

export interface DisposableEnvOptions {
  platform?: Platform;
  /** Create the folders (default). A test of the Windows form on another system passes false. */
  create?: boolean;
  /** Pass-through of the system folder variable on Windows (default: this process's). */
  systemRoot?: string;
}

/**
 * The explicit environment of a fixture run of the real command: disposable home, configuration, data and state
 * folders, telemetry and update checks off. On Windows the profile variables the command falls back to (profile,
 * roaming and local application data, home drive and path, temporary folders) are disposable too, so nothing
 * reaches the real profile; only the system folder is passed through.
 */
export function disposableEnv(home: string, searchDirs: readonly string[], options: DisposableEnvOptions = {}): Record<string, string> {
  const platform = options.platform ?? hostPlatform();
  const win = platform === 'win32';
  const at = (name: string) => (win ? win32.join(home, name) : join(home, name));
  if (options.create !== false) for (const sub of ['home', 'config', 'data', 'state', 'tmp', 'appdata', 'localappdata']) mkdirSync(join(home, sub), { recursive: true });
  const env: Record<string, string> = {
    HOME: at('home'),
    XDG_CONFIG_HOME: at('config'),
    XDG_DATA_HOME: at('data'),
    XDG_STATE_HOME: at('state'),
    PATH: searchDirs.join(win ? ';' : delimiter),
    OPENSPEC_TELEMETRY: '0',
    DO_NOT_TRACK: '1',
    OPENSPEC_NO_UPDATE_CHECK: '1',
    OPENSPEC_NO_COMPLETIONS: '1',
    NO_COLOR: '1',
  };
  if (win) {
    const profile = win32.parse(at('home'));
    env.USERPROFILE = at('home');
    env.APPDATA = at('appdata');
    env.LOCALAPPDATA = at('localappdata');
    env.HOMEDRIVE = profile.root.replace(/[\\/]+$/, '');
    env.HOMEPATH = at('home').slice(env.HOMEDRIVE.length);
    env.TEMP = at('tmp');
    env.TMP = at('tmp');
    const systemRoot = options.systemRoot ?? process.env.SystemRoot ?? process.env.SYSTEMROOT;
    if (systemRoot) env.SystemRoot = systemRoot;
  }
  return env;
}

/** The filtered search path of a real run: the prefix's launcher folder, the folder of the running `node`, and the system folders `env` lives in. */
export function realSearchPath(layout: PrefixLayout): string[] {
  return [layout.searchDir, dirname(process.execPath), ...(layout.platform === 'win32' ? [] : ['/usr/bin', '/bin'])];
}

// ---------------------------------------------------------------------------
// Pins: sanitiser, checks, generation

export interface PinFile { args: string[]; exitCode: number; stdout: unknown }

export interface Replacement { from: string; to: string }

/** Builds the replacements for one run: each real spelling (as given and resolved) of a folder becomes its token, longest first. */
export function replacementsFor(folders: ReadonlyArray<{ path: string; token: string; asGiven?: boolean }>): Replacement[] {
  const out: Replacement[] = [];
  for (const { path, token, asGiven } of folders) {
    const spellings = new Set([path]);
    // A folder named through a link keeps its own token: its resolved spelling belongs to another folder.
    if (!asGiven) try { spellings.add(realpathSync(path)); } catch { /* folder already gone */ }
    for (const spelling of spellings) out.push({ from: spelling, to: token });
  }
  return out.sort((a, b) => b.from.length - a.from.length);
}

export function sanitize(text: string, replacements: readonly Replacement[]): string {
  let out = text;
  for (const { from, to } of replacements) out = out.split(from).join(to);
  return out;
}

const ISO_TIME = /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(?:\.\d+)?Z/g;
// An absolute path starts where a string starts or after a delimiter; `specs/**/*.md` and `and/or` do not match.
const ABSOLUTE_POSIX = /(?:^|[\s"'`(=,:\[])(\/[A-Za-z0-9._@+~-][^\s"'`)\]]*)/g;
const ABSOLUTE_WINDOWS = /(?:^|[\s"'`(=,:\[])([A-Za-z]:[\\/][^\s"'`)\]]*)/g;

/** Everything in pinned text that must not be there: absolute paths outside the synthetic root, varying times. */
export function pinProblems(text: string): string[] {
  const problems: string[] = [];
  for (const match of text.matchAll(ABSOLUTE_POSIX)) {
    const path = match[1];
    if (path !== SYNTHETIC_ROOT && !path.startsWith(`${SYNTHETIC_ROOT}/`)) problems.push(`absolute path outside the synthetic root: ${path}`);
  }
  for (const match of text.matchAll(ABSOLUTE_WINDOWS)) problems.push(`windows path: ${match[1]}`);
  for (const match of text.matchAll(ISO_TIME)) {
    if (match[0] !== FIXED_MTIME.toISOString()) problems.push(`varying timestamp: ${match[0]}`);
  }
  return problems;
}

/** Same rule as `pinProblems`, applied to the string values of a parsed pin (its raw text can hide a path behind JSON escapes). */
export function pinValueProblems(pin: PinFile): string[] {
  const out: string[] = [];
  const visit = (value: unknown) => {
    if (typeof value === 'string') out.push(...pinProblems(value));
    else if (Array.isArray(value)) value.forEach(visit);
    else if (value && typeof value === 'object') Object.values(value).forEach(visit);
  };
  visit(pin.args);
  visit(pin.stdout);
  return out;
}

/** Order-insensitive identity of an argument list: words, `--store`/`--change` pairs, and bare flags. */
export function argsKey(args: readonly string[]): string {
  const words: string[] = [], pairs: string[] = [], flags: string[] = [];
  for (let i = 0; i < args.length; i++) {
    const a = args[i];
    if (a === '--store' || a === '--change') pairs.push(`${a}=${args[++i]}`);
    else if (a.startsWith('--')) flags.push(a);
    else words.push(a);
  }
  return JSON.stringify([words, pairs.sort(), flags.sort()]);
}

export function pinSlug(args: readonly string[]): string {
  return args.filter((a) => a !== '--json').map((a) => a.replace(/^--/, '').replace(/[^A-Za-z0-9._-]+/g, '-')).join('-');
}

export function pinFileName(args: readonly string[]): string {
  return `${pinSlug(args)}.json`;
}

function subdirs(dir: string): string[] {
  return existsSync(dir) ? readdirSync(dir, { withFileTypes: true }).filter((e) => e.isDirectory()).map((e) => e.name).sort() : [];
}

/** The reads pinned for a root: the list reads, the all-status read, each change's status and apply reads, an archived name, an unknown name. */
export function rootCommands(openspecDir: string): string[][] {
  const changes = subdirs(join(openspecDir, 'changes')).filter((name) => name !== 'archive');
  const archived = subdirs(join(openspecDir, 'changes', 'archive'));
  const commands: string[][] = [['list', '--json'], ['list', '--archived', '--json'], ['status', '--all', '--json']];
  for (const name of changes) commands.push(['status', '--change', name, '--json'], ['instructions', 'apply', '--change', name, '--json']);
  if (archived.length) commands.push(['status', '--change', archived[0], '--json'], ['instructions', 'apply', '--change', archived[0], '--json']);
  commands.push(['status', '--change', 'no-such-change', '--json']);
  return commands;
}

/** The reads pinned for a registered store, each with the store selector. */
export function storeCommands(id: string): string[][] {
  return [
    ['list', '--json', '--store', id],
    ['status', '--all', '--json', '--store', id],
    ['status', '--change', 'add-export', '--json', '--store', id],
    ['instructions', 'apply', '--change', 'add-export', '--json', '--store', id],
  ];
}

export const GLOBAL_COMMANDS: string[][] = [['version', '--json'], ['store', 'list', '--json']];

export function pinText(pin: PinFile): string {
  return `${JSON.stringify(pin, null, 2)}\n`;
}

export function readPinSet(dir: string): Map<string, PinFile> {
  const out = new Map<string, PinFile>();
  for (const name of readdirSync(dir).filter((n) => n.endsWith('.json')).sort()) out.set(name, JSON.parse(readFileSync(join(dir, name), 'utf8')) as PinFile);
  return out;
}

export function pinSetNames(releaseDir: string): string[] {
  return subdirs(releaseDir);
}

export interface RealRun { status: number | null; stdout: string }

/** Runs the real command from `cwd` (a run folder) with an explicit environment, no shell, closed input. */
export function runReal(command: string, args: readonly string[], cwd: string, env: Record<string, string>): RealRun {
  const result = spawnSync(command, [...args], { cwd, env, shell: false, input: '', encoding: 'utf8', timeout: 120_000, maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', 'ignore'] });
  if (result.error) throw result.error;
  return { status: result.status, stdout: result.stdout };
}

export interface GenerateOptions {
  version: string;
  /** Fresh scratch folder (created if missing). Holds the install, the disposable homes and the copied roots. */
  work: string;
  /** Pin folder of this release to write. */
  outDir: string;
  npm?: string[];
  /** Use an already installed prefix instead of running npm ci. */
  prefix?: string;
}

export interface GenerateResult { files: string[]; store: { registeredRoot: string; reportedRoot: string; source: string | undefined }; canaryMarkerFound: boolean; unchangedRoots: boolean }

/**
 * Regenerates the pins of one release. Every real command runs from a run folder that holds only the link to a
 * copied root's `openspec` folder (or nothing, for global and store reads). Throws if any pin holds a problem.
 */
export function generatePins(options: GenerateOptions): GenerateResult {
  if (process.platform === 'win32') throw new Error('Pins are regenerated on Linux or macOS only');
  // A mode of zero does not stop root from reading a file, so an "unreadable" pin set would silently record a normal read.
  if (!canMakeUnreadable() && rootPinSets().some((set) => set.conditions.some((c) => c.kind === 'unreadable'))) {
    throw new Error('Pins need a file that this process cannot read; regenerate as a non-root user on Linux or macOS');
  }
  const work = resolve(options.work);
  mkdirSync(work, { recursive: true });
  const layout = options.prefix ? prefixLayout(options.prefix) : installRelease({ version: options.version, prefix: join(work, 'prefix'), npm: options.npm, scratch: work });
  const env = disposableEnv(join(work, 'disposable'), realSearchPath(layout));
  const runParent = join(work, 'runs');
  const written: string[] = [];
  rmSync(options.outDir, { recursive: true, force: true });

  const installDirs = [{ path: layout.packageDir, token: INSTALL_TOKEN }];
  const run = (args: string[], link: string | undefined, folders: Array<{ path: string; token: string; asGiven?: boolean }>): { pin: PinFile; text: string } => {
    const folder = makeRunFolder(runParent, link);
    try {
      const { status, stdout } = runReal(layout.command, args, folder.dir, env);
      const text = sanitize(stdout, replacementsFor([...folders, { path: folder.dir, token: RUN_TOKEN }, ...installDirs]));
      let parsed: unknown = text;
      try { parsed = JSON.parse(text); } catch { /* text reply */ }
      return { pin: { args, exitCode: status ?? -1, stdout: parsed }, text };
    } finally {
      folder.remove();
    }
  };
  const save = (set: string, pin: PinFile) => {
    const problems = pinValueProblems(pin);
    if (problems.length) throw new Error(`Pin ${set}/${pinFileName(pin.args)} holds: ${problems.join('; ')}`);
    const dir = join(options.outDir, set);
    mkdirSync(dir, { recursive: true });
    const file = join(dir, pinFileName(pin.args));
    if (existsSync(file)) throw new Error(`Two reads share the pin file ${file}`);
    writeFileSync(file, pinText(pin));
    written.push(file);
  };

  // Stores: registered from a committed store root, through a symlinked parent, into the disposable data home only.
  const storeReal = join(work, 'stores', 'real');
  const storeCopy = copyRoot(join(STORES_DIR, STORE_ID), storeReal);
  const storeAlias = join(work, 'stores', 'alias');
  symlinkSync(storeReal, storeAlias);
  const storeFolders = [{ path: join(storeAlias, STORE_ID), token: STORE_ALIAS_TOKEN, asGiven: true }, { path: storeCopy.root, token: STORE_TOKEN }];
  // Registration changes the disposable registry only. Its reply is not pinned.
  const registered = run(['store', 'register', join(storeAlias, STORE_ID), '--id', STORE_ID, '--json'], undefined, storeFolders);
  if (registered.pin.exitCode !== 0) throw new Error(`Store registration failed: ${registered.text}`);

  for (const args of GLOBAL_COMMANDS) save('global', run(args, undefined, storeFolders).pin);
  let storeSource: string | undefined;
  for (const args of storeCommands(STORE_ID)) {
    const { pin } = run(args, undefined, storeFolders);
    save(`store-${STORE_ID}`, pin);
    const root = (pin.stdout as { root?: { source?: string } }).root;
    if (args[0] === 'list' && root) storeSource = root.source;
  }
  const storeList = readPinSet(join(options.outDir, 'global')).get('store-list.json')!.stdout as { stores: Array<{ root: string }> };
  const storeRead = readPinSet(join(options.outDir, `store-${STORE_ID}`)).get(`list-store-${STORE_ID}.json`)!.stdout as { root: { path: string } };

  let canaryMarkerFound = false;
  let unchangedRoots = true;
  for (const set of rootPinSets()) {
    const copy = copyRoot(set.root, join(work, 'roots'), set.conditions, set.name);
    const before = snapshotTree(copy.root);
    try {
      for (const args of rootCommands(copy.openspec)) {
        const { pin } = run(args, copy.openspec, [{ path: copy.root, token: SYNTHETIC_ROOT }]);
        save(set.name, pin);
      }
      if (set.root === 'canary' && existsSync(join(copy.openspec, 'CANARY-MARKER'))) canaryMarkerFound = true;
      const after = snapshotTree(copy.root);
      if (before.size !== after.size || [...before].some(([k, v]) => after.get(k) !== v)) unchangedRoots = false;
    } finally {
      copy.remove();
    }
  }
  storeCopy.remove();
  for (const set of pinSetNames(options.outDir)) {
    const source = pinSetSource(set);
    if (!source) continue;
    const file = join(options.outDir, set, TREE_DIGEST_FILE);
    writeFileSync(file, `${treeDigest(source.dir, source.conditions)}\n`);
    written.push(file);
  }
  return { files: written, store: { registeredRoot: storeList.stores[0].root, reportedRoot: storeRead.root.path, source: storeSource }, canaryMarkerFound, unchangedRoots };
}

// ---------------------------------------------------------------------------
// Comparing two releases

export interface PinDifference { set: string; file: string; path: string; a: unknown; b: unknown }

function diffValue(a: unknown, b: unknown, path: string, out: Array<{ path: string; a: unknown; b: unknown }>) {
  if (JSON.stringify(a) === JSON.stringify(b)) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    if (a.length !== b.length) { out.push({ path: `${path}.length`, a: a.length, b: b.length }); }
    for (let i = 0; i < Math.min(a.length, b.length); i++) diffValue(a[i], b[i], `${path}[${i}]`, out);
    return;
  }
  if (a && b && typeof a === 'object' && typeof b === 'object' && !Array.isArray(a) && !Array.isArray(b)) {
    const keys = new Set([...Object.keys(a), ...Object.keys(b)]);
    for (const key of [...keys].sort()) {
      const [x, y] = [(a as Record<string, unknown>)[key], (b as Record<string, unknown>)[key]];
      if (!(key in a)) out.push({ path: `${path}.${key}`, a: undefined, b: y });
      else if (!(key in b)) out.push({ path: `${path}.${key}`, a: x, b: undefined });
      else diffValue(x, y, `${path}.${key}`, out);
    }
    return;
  }
  out.push({ path, a, b });
}

/** Fields the reading service uses (design, "Commands"/"Versions"); anything else is context. */
const NEEDED = [
  /^\.exitCode$/, /^\.stdout\.version$/, /^\.stdout\.schemaVersion$/,
  /^\.stdout\.changes(\.length|\[\d+\]\.(name|completedTasks|totalTasks|status|archived))$/,
  /^\.stdout\.root\.(path|source|store_id)$/, /^\.stdout\.stores/,
  /^\.stdout\.changeName$/, /^\.stdout\.schemaName$/, /^\.stdout\.applyRequires/, /^\.stdout\.isComplete$/, /^\.stdout\.isPlanningComplete$/,
  /^\.stdout\.artifacts/, /^\.stdout\.progress/, /^\.stdout\.tasks/, /^\.stdout\.taskTrackingConfigured$/, /^\.stdout\.state$/,
  /^\.stdout\.unavailableTrackingFiles/, /^\.stdout\.contextFiles/, /^\.stdout\.status/,
  /^\.stdout\.changes\[\d+\]\.(changeName|schemaName|isComplete|isPlanningComplete|applyRequires.*|artifacts.*)$/,
];

export function comparePins(dirA: string, dirB: string): { needed: PinDifference[]; other: PinDifference[]; onlyInA: string[]; onlyInB: string[] } {
  const needed: PinDifference[] = [], other: PinDifference[] = [], onlyInA: string[] = [], onlyInB: string[] = [];
  const setsA = new Set(pinSetNames(dirA)), setsB = new Set(pinSetNames(dirB));
  for (const set of [...new Set([...setsA, ...setsB])].sort()) {
    if (!setsA.has(set)) { onlyInB.push(set); continue; }
    if (!setsB.has(set)) { onlyInA.push(set); continue; }
    const [pa, pb] = [readPinSet(join(dirA, set)), readPinSet(join(dirB, set))];
    for (const file of [...new Set([...pa.keys(), ...pb.keys()])].sort()) {
      if (!pa.has(file)) { onlyInB.push(`${set}/${file}`); continue; }
      if (!pb.has(file)) { onlyInA.push(`${set}/${file}`); continue; }
      const diffs: Array<{ path: string; a: unknown; b: unknown }> = [];
      diffValue(pa.get(file), pb.get(file), '', diffs);
      for (const diff of diffs) (NEEDED.some((re) => re.test(diff.path)) ? needed : other).push({ set, file, ...diff });
    }
  }
  return { needed, other, onlyInA, onlyInB };
}

// ---------------------------------------------------------------------------
// Running the stand-in (tests)

export interface InvocationRecord {
  argv: string[]; cwd: string; pid: number; env: Record<string, string>; variant: string;
  workdirFileLoaded?: string | null; childPid?: number; childStdio?: string;
}

export function readRecords(file: string): InvocationRecord[] {
  if (!existsSync(file)) return [];
  return readFileSync(file, 'utf8').split('\n').filter(Boolean).map((line) => JSON.parse(line) as InvocationRecord);
}

export interface StandinRun { status: number | null; stdout: string; signal: NodeJS.Signals | null; timedOut: boolean; bytes: number; stderrBytes: number }

/** Starts the stand-in's script through the running `node` (no shell), with closed input, an explicit environment and a hard timeout. */
export function runStandin(install: Pick<StandinInstall, 'scriptPath'>, args: readonly string[], cwd: string, env: Record<string, string>, timeoutMs = 20_000, captureStderr = false): StandinRun {
  const result = spawnSync(process.execPath, [install.scriptPath, ...args], {
    cwd, env, shell: false, input: '', timeout: timeoutMs, killSignal: 'SIGKILL', maxBuffer: 64 * 1024 * 1024, stdio: ['pipe', 'pipe', captureStderr ? 'pipe' : 'ignore'],
  });
  const timedOut = result.error !== undefined && (result.error as NodeJS.ErrnoException).code === 'ETIMEDOUT';
  const stdout = result.stdout ? result.stdout.toString('utf8') : '';
  return { status: result.status, stdout, signal: result.signal, timedOut, bytes: result.stdout ? result.stdout.length : 0, stderrBytes: result.stderr ? result.stderr.length : 0 };
}

export function isAlive(pid: number): boolean {
  try { process.kill(pid, 0); return true; } catch { return false; }
}

export function killIfAlive(pid: number | undefined) {
  if (pid === undefined) return;
  try { process.kill(pid, 'SIGKILL'); } catch { /* already gone */ }
}
