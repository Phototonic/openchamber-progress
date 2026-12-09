/**
 * Maintainer script for the OpenSpec fixture pins. The only place (besides CI's install step) that reaches the
 * npm registry: it runs `npm ci --ignore-scripts` from the committed lock folders into a temporary prefix, then
 * reads the corpus with the real command through run folders that hold only a link.
 *
 *   node --experimental-strip-types scripts/openspec-fixtures.ts regenerate [--version 2.2.0]... [--work <dir>] [--out <dir>]
 *   node --experimental-strip-types scripts/openspec-fixtures.ts check [--version 2.2.0]... [--work <dir>]
 *   node --experimental-strip-types scripts/openspec-fixtures.ts compare [<releaseA> <releaseB>]
 *
 * All logic lives in tests/backend/openspec-fixture.ts.
 */
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { comparePins, generatePins, PINS_DIR, pinSetNames, testedReleases } from '../tests/backend/openspec-fixture.ts';

function option(args: string[], name: string): string[] {
  const out: string[] = [];
  for (let i = 0; i < args.length; i++) if (args[i] === name) out.push(args[++i]);
  return out;
}

function snapshot(dir: string): Map<string, string> {
  const out = new Map<string, string>();
  for (const set of pinSetNames(dir)) for (const name of readdirSync(join(dir, set))) out.set(`${set}/${name}`, readFileSync(join(dir, set, name), 'utf8'));
  return out;
}

function main(argv: string[]): number {
  const [command, ...rest] = argv;
  const releases = option(rest, '--version');
  const chosen = releases.length ? releases : testedReleases();
  // A scratch folder this script made is removed on every path out, including a failure. A folder named with
  // --work belongs to the caller and is left alone.
  const given = option(rest, '--work')[0];
  const scratch = given ?? mkdtempSync(join(tmpdir(), 'openspec-pins-'));
  mkdirSync(scratch, { recursive: true });
  try {
    return run(command, rest, chosen, scratch);
  } finally {
    if (!given) rmSync(scratch, { recursive: true, force: true });
  }
}

function run(command: string | undefined, rest: string[], chosen: string[], scratch: string): number {
  if (command === 'regenerate' || command === 'check') {
    const out = resolve(option(rest, '--out')[0] ?? (command === 'check' ? join(scratch, 'check-pins') : PINS_DIR));
    let failed = false;
    for (const version of chosen) {
      const outDir = join(out, version);
      const result = generatePins({ version, work: join(scratch, `work-${version}`), outDir });
      console.log(`${version}: ${result.files.length} pins written to ${outDir}`);
      console.log(`${version}: store registered at ${result.store.registeredRoot}; a read with the selector reports root ${result.store.reportedRoot} (source ${result.store.source})`);
      if (result.canaryMarkerFound || !result.unchangedRoots) { console.error(`${version}: a root changed or the canary marker appeared`); failed = true; }
      if (command === 'check') {
        const [a, b] = [snapshot(join(PINS_DIR, version)), snapshot(outDir)];
        const different = [...new Set([...a.keys(), ...b.keys()])].filter((key) => a.get(key) !== b.get(key));
        if (different.length) { console.error(`${version}: committed pins differ from a fresh run: ${different.join(', ')}`); failed = true; }
        else console.log(`${version}: committed pins equal a fresh run byte for byte`);
      }
    }
    return failed ? 1 : 0;
  }
  if (command === 'compare') {
    const [a, b] = rest.filter((arg) => /^\d+\.\d+\.\d+$/.test(arg)).length === 2 ? rest : testedReleases().slice(-2);
    const { needed, other, onlyInA, onlyInB } = comparePins(join(PINS_DIR, a), join(PINS_DIR, b));
    const show = (value: unknown) => (JSON.stringify(value) ?? 'absent').slice(0, 120);
    console.log(`${a} vs ${b}: ${needed.length} differences in fields the service reads, ${other.length} in other fields`);
    for (const name of onlyInA) console.log(`only in ${a}: ${name}`);
    for (const name of onlyInB) console.log(`only in ${b}: ${name}`);
    for (const d of needed) console.log(`${d.set}/${d.file} ${d.path}: ${show(d.a)} -> ${show(d.b)}`);
    if (rest.includes('--all')) for (const d of other) console.log(`(other) ${d.set}/${d.file} ${d.path}: ${show(d.a)} -> ${show(d.b)}`);
    return 0;
  }
  console.error('usage: openspec-fixtures.ts regenerate|check|compare [--version x.y.z]... [--work dir] [--out dir]');
  return 2;
}

process.exitCode = main(process.argv.slice(2));
