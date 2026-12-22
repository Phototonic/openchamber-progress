import { chmodSync, readFileSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { BEADS_COMMANDS } from '../../shared/beads.ts';

// A recording stand-in for `bd`: a script of that name that answers with the recorded replies or as a test tells it. The
// service's own resolver refuses a script, so a test that uses it brings a resolver of its own.

const fixture = (name: string): string => readFileSync(new URL(`../fixtures/beads/relationships/${name}.json`, import.meta.url), 'utf8');

/** How the stand-in answers one command: the recorded reply unless said otherwise. */
export interface Answer { out?: string; bytes?: number; err?: string; code?: number; waitMs?: number }
export type Answers = Partial<Record<keyof typeof BEADS_COMMANDS, Answer>>;
export interface BdRecord { args: string[]; env: Record<string, string>; cwd: string; at: 'start' | 'end' }

/** Writes the script into an empty folder. */
export function installBd(folder: string, answers: Answers = {}) {
  const program = path.join(folder, 'bd'), log = path.join(folder, 'log');
  const tell = (next: Answers): void => writeFileSync(path.join(folder, 'answers.json'), JSON.stringify(next));
  for (const name of Object.keys(BEADS_COMMANDS)) writeFileSync(path.join(folder, `${name}.json`), fixture(name));
  writeFileSync(log, '');
  tell(answers);
  writeFileSync(program, `#!${process.execPath}
const fs = require('node:fs'), path = require('node:path');
const args = process.argv.slice(2), name = args.find(arg => !arg.startsWith('-'));
const note = at => fs.appendFileSync(path.join(__dirname, 'log'), JSON.stringify({ args, env: process.env, cwd: process.cwd(), at }) + '\\n');
const { out, bytes, err, code = 0, waitMs = 0 } = JSON.parse(fs.readFileSync(path.join(__dirname, 'answers.json'), 'utf8'))[name] ?? {};
note('start');
setTimeout(() => {
  if (err) fs.writeSync(2, err);
  const text = bytes ? 'x'.repeat(bytes) : out ?? (code ? '' : fs.readFileSync(path.join(__dirname, name + '.json'), 'utf8'));
  process.stdout.write(text, () => { note('end'); process.exitCode = code; });
}, waitMs);
`);
  chmodSync(program, 0o700);
  const records = (): BdRecord[] => readFileSync(log, 'utf8').split('\n').filter(Boolean).map(line => JSON.parse(line) as BdRecord);
  const started = (): string[] => records().filter(record => record.at === 'start').map(record => record.args.find(arg => !arg.startsWith('-'))!);
  return { program, tell, records, started };
}
