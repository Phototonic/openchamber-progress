// Loads interface source for a test, on a fake page. Imports are followed to the real modules, the
// SDK's UI kit included, unless the test stubs one by name; a missing import fails with both names.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, isAbsolute, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileFunction } from 'node:vm';
import type TypeScript from 'typescript';
import { createPage, type FakePage } from './fake-page.ts';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const PAGE_PACKAGE = '@openchamber/sdk';
const require = createRequire(import.meta.url);

/** A file's path from the repository root, as stubs and `module()` spell it. */
const named = (path: string) => relative(ROOT, path).replaceAll('\\', '/');

type Exports = Record<string, any>;
/** Replaces a module, or, given a function, only the names it returns: the rest stay the real module's. */
export type Stub = object | ((real: any) => object);
export interface LoadOptions {
  page?: FakePage;
  /** By path from the repository root (`ui/shared/live.ts`) or package name (`@openchamber/sdk`). */
  stubs?: Record<string, Stub>;
  /** Names the modules see besides, or instead of, the page's own. */
  globals?: Record<string, unknown>;
  /** Code to replace before it runs, wherever it is: for a build switch, or to take away the first of two guards. */
  edits?: Record<string, string>;
}

// --- source to code --------------------------------------------------------------------------------

const RECIPE = 'v1';
const CACHE = resolve(ROOT, 'node_modules/.cache/agent-progress-ui-modules');
const code = new Map<string, string>();

/** A module's CommonJS code. It is kept on disk by content, so only a changed file loads the compiler. */
function codeOf(file: string) {
  const known = code.get(file);
  if (known !== undefined) return known;
  const source = readFileSync(resolve(ROOT, file), 'utf8');
  const stamp = `//${createHash('sha256').update(`${RECIPE}\n${require('typescript/package.json').version}\n${source}`).digest('hex')}\n`;
  const saved = resolve(CACHE, `${file.replace(/[^\w.-]+/g, '_')}.js`);
  const kept = !file.startsWith('..') && !isAbsolute(file); // Only the repository's own files.
  let text = kept && existsSync(saved) ? readFileSync(saved, 'utf8') : '';
  if (!text.startsWith(stamp)) {
    text = stamp + transpile(file, source);
    if (kept) try {
      mkdirSync(CACHE, { recursive: true });
      writeFileSync(`${saved}.${process.pid}`, text);
      renameSync(`${saved}.${process.pid}`, saved);
    } catch { /* A read-only checkout only loses the cache. */ }
  }
  code.set(file, text);
  return text;
}

/** CommonJS plus a report of the module's top-level names, constants made replaceable, for `internals`. */
function transpile(file: string, source: string) {
  const ts = require('typescript') as typeof TypeScript;
  const names: string[] = [];
  let text = source;
  const collect = (name: TypeScript.BindingName) => { if (ts.isIdentifier(name)) names.push(name.text); else for (const e of name.elements) if (!ts.isOmittedExpression(e)) collect(e.name); };
  const parsed = ts.createSourceFile(file, source, ts.ScriptTarget.Latest, true);
  for (const s of parsed.statements) {
    if (ts.canHaveModifiers(s) && ts.getModifiers(s)?.some(m => m.kind === ts.SyntaxKind.DeclareKeyword || m.kind === ts.SyntaxKind.DefaultKeyword)) continue;
    if (ts.isVariableStatement(s)) {
      const list = s.declarationList, at = list.getStart(parsed);
      for (const d of list.declarations) collect(d.name);
      if (list.flags & ts.NodeFlags.Const) text = `${text.slice(0, at)}let  ${text.slice(at + 5)}`;
    } else if ((ts.isFunctionDeclaration(s) && s.body || ts.isClassDeclaration(s)) && s.name) names.push(s.name.text);
  }
  const report = [...new Set(names)].map(n => `get ${n}() { return ${n}; }, set ${n}($value) { ${n} = $value; }`).join(', ');
  return ts.transpileModule(`${text}\n;$internals({ ${report} });\n`, {
    fileName: file, compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022, allowJs: true },
  }).outputText;
}

type Compiled = (this: unknown, ...args: unknown[]) => void;
const compiled = new Map<string, Compiled>();
function compile(file: string, names: string[], edits: Record<string, string>) {
  const text = codeOf(file), mine = Object.entries(edits).filter(([from]) => text.includes(from));
  const key = [file, names, ...mine.flat()].join('\n');
  let run = compiled.get(key);
  if (!run) compiled.set(key, run = compileFunction(mine.reduce((code, [from, to]) => code.replace(from, () => to), text), ['exports', 'require', '$internals', ...names], { filename: resolve(ROOT, file) }) as Compiled);
  return run;
}

// --- loading ---------------------------------------------------------------------------------------

/** The page-side file behind an import, a package Node can load itself, or null when there is neither. */
function locate(importer: string, specifier: string): { file: string } | { native: string } | null {
  if (specifier.startsWith('.')) {
    const path = resolve(ROOT, dirname(importer), specifier);
    return existsSync(path) ? { file: named(path) } : null;
  }
  try {
    if (specifier === PAGE_PACKAGE || specifier.startsWith(`${PAGE_PACKAGE}/`)) return { file: named(fileURLToPath(import.meta.resolve(specifier))) };
    return { native: require.resolve(specifier) };
  } catch { return null; }
}

/** A stub answers only for what it defines: reading another name fails instead of giving undefined. */
function strict(name: string, stub: object): Exports {
  return new Proxy(stub as Exports, {
    get(target, key, receiver) {
      if (typeof key === 'string' && key !== '__esModule' && !(key in target)) throw new Error(`The stub for ${name} has no ${JSON.stringify(key)}, which a loaded module uses.`);
      return Reflect.get(target, key, receiver);
    },
  });
}

/**
 * Loads `entry` (a path from the repository root) and everything it imports, as fresh module copies.
 * `internals` reads and replaces a top-level name, exported or not, in whichever loaded module declares
 * it, so a test does not care which file a function lives in. The entry's own name wins, then the
 * repository's modules over a package's.
 */
export function loadUi(entry: string, options: LoadOptions = {}) {
  const page = options.page ?? createPage();
  const stubs = options.stubs ?? {};
  const globals: Record<string, unknown> = { ...page.globals, ...options.globals };
  globals.globalThis = { ...globals };
  const names = Object.keys(globals), values = Object.values(globals);
  const modules = new Map<string, Exports>(), scopes = new Map<string, Exports>(), used = new Set<string>();

  for (const name of Object.keys(stubs)) if (/^(ui|shared)\//.test(name) && !existsSync(resolve(ROOT, name))) throw new Error(`Cannot stub ${name}: there is no such file.`);

  const edits = options.edits ?? {}, edited = new Map(Object.keys(edits).map(from => [from, 0]));
  const load = (file: string): Exports => {
    const known = modules.get(file);
    if (known) return known;
    const exports: Exports = {};
    modules.set(file, exports);
    for (const [from, count] of edited) edited.set(from, count + codeOf(file).split(from).length - 1);
    compile(file, names, edits).call(undefined, exports, (specifier: string) => use(file, specifier), (scope: Exports) => { scopes.set(file, scope); }, ...values);
    return exports;
  };
  const replaced = new Map<string, Exports>();
  const use = (importer: string, specifier: string): Exports => {
    const found = locate(importer, specifier);
    const name = found && 'file' in found && specifier.startsWith('.') ? found.file : specifier;
    const stub = stubs[name];
    if (stub) {
      used.add(name);
      let answer = replaced.get(name);
      if (!answer) {
        if (typeof stub !== 'function') answer = strict(name, stub);
        else {
          if (!found || !('file' in found)) throw new Error(`${name} has no real module to replace parts of.`);
          const real = load(found.file);
          answer = strict(name, Object.create(real, Object.getOwnPropertyDescriptors(stub(real))));
        }
        replaced.set(name, answer);
      }
      return answer;
    }
    if (!found) throw new Error(`${importer} imports ${JSON.stringify(specifier)}, which does not exist and has no stub.`);
    if ('file' in found) return load(found.file);
    const native = require(found.native);
    return native.__esModule ? native : Object.assign(Object.create(native), { default: native });
  };

  const exports = load(entry);
  const idle = Object.keys(stubs).filter(name => !used.has(name));
  if (idle.length) throw new Error(`${entry} loads nothing that imports ${idle.join(', ')}: remove the stub or name the module that is imported now.`);

  for (const [from, count] of edited) if (count !== 1) throw new Error(`${JSON.stringify(from)} is ${count} times in what ${entry} loads, not once.`);

  const owner = (name: string) => {
    const entryScope = scopes.get(entry)!;
    if (name in entryScope) return entryScope;
    const every = [...scopes].filter(([, scope]) => name in scope), own = every.filter(([file]) => !file.includes('node_modules/'));
    const found = own.length ? own : every;
    if (found.length !== 1) throw new Error(found.length ? `${name} is declared in ${found.map(([file]) => file).join(' and ')}: read it from one with internalsOf().` : `No module loaded by ${entry} declares ${name}.`);
    return found[0]![1];
  };
  return {
    page,
    exports: exports as any,
    /** The loaded copy of a module, by path from the repository root. */
    module(file: string): any { const m = modules.get(file); if (!m) throw new Error(`${entry} did not load ${file}.`); return m; },
    internals: new Proxy({} as Exports, {
      get: (_, name) => typeof name === 'string' ? owner(name)[name] : undefined,
      set: (_, name, value) => { owner(String(name))[String(name)] = value; return true; },
      has: (_, name) => [...scopes.values()].some(scope => name in scope),
    }),
    internalsOf(file: string): Exports { const scope = scopes.get(file); if (!scope) throw new Error(`${entry} did not load ${file}.`); return scope; },
  };
}
export type LoadedUi = ReturnType<typeof loadUi>;
