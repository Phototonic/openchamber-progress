/** Fixture-only transport: let the host choose refs and actions; use one owned bare repository. */
import { writeFileSync } from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';

/** `projects` are the fixture's own project folders: what the host asks Git there is answered as on any machine. Without
 * them such a question is refused, and the host then reports that it could not look for the projects' worktrees. */
export function writeGuestGitRemote(root: string, source: string, bare: string, projects: readonly string[] = []) {
  const binary = path.join(root, 'fixture-git.cjs');
  const commands = path.join(root, 'git-commands.jsonl');
  writeFileSync(binary, `#!${process.execPath}
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const path = require('node:path');
const root = ${javascriptLiteral(root)};
const source = ${javascriptLiteral(source)};
const remote = ${javascriptLiteral(pathToFileURL(bare).href)};
const commands = ${javascriptLiteral(commands)};
const args = process.argv.slice(2);
const withinRoot = dir => {
  assert.equal(path.resolve(dir), dir);
  assert.ok(dir.startsWith(root + path.sep), 'Git path outside fixture');
};
const env = {
  PATH: '/usr/bin:/bin', HOME: root + '/home', TMPDIR: root + '/tmp',
  XDG_CONFIG_HOME: root + '/config', GIT_CONFIG_NOSYSTEM: '1',
  GIT_CONFIG_GLOBAL: '/dev/null', GIT_TERMINAL_PROMPT: '0',
  GIT_ASKPASS: '/bin/false', GIT_ALLOW_PROTOCOL: 'file',
};
const git = (argv, stdio = 'inherit') => spawnSync('/usr/bin/git', [
  '-c', 'credential.helper=', '-c', 'core.hooksPath=/dev/null', ...argv,
], { env, stdio, encoding: 'utf8' });
const projects = ${javascriptLiteral(projects)};
const folder = path.resolve(args.includes('-C') ? args[args.indexOf('-C') + 1] : process.cwd());
if (projects.some(project => folder === project || folder.startsWith(project + path.sep))) {
  process.exit(git(args).status ?? 1);
}
const configs = new Set();
let i = 0;
while (args[i] === '-c') {
  const config = args[i + 1];
  assert.ok(['http.followRedirects=false', 'protocol.version=2'].includes(config));
  configs.add(config);
  i += 2;
}
let scratch;
if (args[i] === '--git-dir') {
  scratch = args[i + 1];
  withinRoot(fs.realpathSync(scratch));
  assert.equal(scratch, process.cwd());
  assert.ok(path.basename(scratch).startsWith('openchamber-update-check-'));
  i += 2;
}
const [op, ...tail] = args.slice(i);
let ref = null;
if (op === 'clone') {
  assert.equal(scratch, undefined);
  const sep = tail.indexOf('--');
  assert.ok(sep >= 0 && tail.length === sep + 3);
  assert.equal(tail[sep + 1], source);
  withinRoot(tail[sep + 2]);
  withinRoot(fs.realpathSync(path.dirname(tail[sep + 2])));
  args[i + sep + 2] = remote;
  if (tail.includes('--branch')) ref = tail[tail.indexOf('--branch') + 1];
} else {
  assert.ok(scratch, 'non-clone command requires owned update scratch');
  if (op === 'init') {
    assert.deepEqual(tail, ['--quiet', '--bare', '--template=']);
  } else if (op === 'remote') {
    assert.deepEqual(tail.slice(0, 2), ['add', '--']);
    assert.equal(tail.length, 4);
    assert.match(tail[2], /^update-[0-9a-f-]+$/);
    assert.equal(tail[3], source);
    args[i + 4] = remote;
  } else if (op === 'fetch') {
    const sep = tail.indexOf('--');
    assert.ok(sep >= 0 && tail.length === sep + 3);
    const name = tail[sep + 1];
    assert.match(name, /^update-[0-9a-f-]+$/);
    const configured = git(['--git-dir', scratch, 'config', '--get', 'remote.' + name + '.url'], 'pipe');
    assert.equal(configured.status, 0);
    assert.equal(configured.stdout.trim(), remote);
    ref = tail[sep + 2];
  } else if (op === 'ls-tree') {
    assert.deepEqual(tail, ['FETCH_HEAD', '--', 'package.json']);
  } else {
    assert.equal(op, 'cat-file');
    assert.equal(tail.length, 2);
    assert.equal(tail[0], 'blob');
    assert.match(tail[1], /^(?:[0-9a-f]{40}|[0-9a-f]{64})$/);
  }
}
// cat-file may lazy-fetch the manifest after a filtered fetch.
if (op === 'clone' || op === 'fetch' || op === 'cat-file') {
  assert.ok(configs.has('http.followRedirects=false'), 'host must disable HTTPS redirects');
  assert.equal(process.env.GIT_TERMINAL_PROMPT, '0', 'host Git must be non-interactive');
}
fs.appendFileSync(commands, JSON.stringify({op, ref}) + '\\n');
process.exit(git(args).status ?? 1);
`, { mode: 0o700 });
  return { binary, commands };
}
