#!/usr/bin/env node
// Recording stand-in for the OpenSpec command, in the Node-script form.
//
// The fixture helper copies this file into a synthetic global npm installation
// at run time, writes `standin-config.json` beside it and starts it like the
// real command. It replays the pinned replies of one release, records every
// invocation (arguments, working directory, environment) as one JSON line, and
// misbehaves in the ways the config names. It never reads the network and never
// writes outside the record file. Plain CommonJS so that it runs on any Node.
'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { spawn } = require('node:child_process');

const SELF_LIMIT_MS = 60000; // every misbehaving variant ends on its own
const config = JSON.parse(fs.readFileSync(path.join(__dirname, 'standin-config.json'), 'utf8'));
const separator = config.separator ?? path.sep;
const args = process.argv.slice(2);

if (args[0] === '--standin-child') {
  setTimeout(() => process.exit(0), SELF_LIMIT_MS);
  setInterval(() => {}, 1000);
} else {
  run();
}

function run() {
  const cwd = process.cwd();
  const entry = { argv: args, cwd, pid: process.pid, env: { ...process.env }, variant: config.variant };

  function record(extra) {
    fs.appendFileSync(config.record, JSON.stringify({ ...entry, ...extra }) + '\n');
  }

  function realOrNull(p) {
    try { return fs.realpathSync(p); } catch { return null; }
  }

  function emit(value, exitCode) {
    process.stdout.write(typeof value === 'string' ? value : JSON.stringify(value, null, 2) + '\n', () => process.exit(exitCode));
  }

  // A pinned path is a token followed by a tail written with forward slashes. Expanding it gives the real folder
  // followed by the tail in the separator of the system being imitated, so a path is never mixed on Windows.
  const TOKEN = /(\/workspace\/sample|<run>|<store>|<install>)([^\s"'`)\]]*)/g;

  function expand(value, bases, linkForm) {
    if (typeof value === 'string') {
      return value.replace(TOKEN, (_, token, tail) => {
        let base = bases[token];
        // Link form: files under the real `openspec` folder are reported under the run folder's link instead.
        if (linkForm && token === '/workspace/sample' && (tail === '/openspec' || tail.startsWith('/openspec/'))) base = bases['<run>'];
        return base === undefined ? `${token}${tail}` : base + (separator === '/' ? tail : tail.split('/').join(separator));
      });
    }
    if (Array.isArray(value)) return value.map((v) => expand(v, bases, linkForm));
    if (value && typeof value === 'object') {
      const out = {};
      for (const [k, v] of Object.entries(value)) out[k] = expand(v, bases, linkForm);
      return out;
    }
    return value;
  }

  function pinSetFor(argv) {
    const storeAt = argv.indexOf('--store');
    if (storeAt >= 0) return { set: `store-${argv[storeAt + 1]}`, store: config.stores[argv[storeAt + 1]] };
    if (argv[0] === 'version' || argv[0] === 'store') return { set: 'global' };
    const target = realOrNull(path.join(cwd, 'openspec'));
    if (!target) return { set: null };
    const root = path.dirname(target);
    return { set: config.roots[root] ?? null, root };
  }

  // Same identity as `argsKey` in the fixture helper: words in order, option pairs and flags without regard to order.
  function argsKey(argv) {
    const words = [], pairs = [], flags = [];
    for (let i = 0; i < argv.length; i++) {
      const a = argv[i];
      if (a === '--store' || a === '--change') pairs.push(`${a}=${argv[++i]}`);
      else if (a.startsWith('--')) flags.push(a);
      else words.push(a);
    }
    return JSON.stringify([words, pairs.sort(), flags.sort()]);
  }

  function loadPin(set, argv) {
    const dir = path.join(config.pinsDir, set);
    const want = argsKey(argv);
    for (const name of fs.readdirSync(dir).sort()) {
      if (!name.endsWith('.json')) continue;
      const pin = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8'));
      if (argsKey(pin.args) === want) return pin;
    }
    return null;
  }

  function failure(message, code) {
    return { status: [{ severity: 'error', code, message }] };
  }

  const workdirFile = path.join(cwd, 'standin-workdir.json');
  const extra = {};
  if (config.variant === 'loads-workdir-file') {
    // Behaves like a program that picks up a configuration file from where it starts.
    extra.workdirFileLoaded = fs.existsSync(workdirFile) ? fs.readFileSync(workdirFile, 'utf8') : null;
  }
  record(extra);

  if (config.variant === 'stderr-flood') {
    // A great deal of error output that nobody has to read; the reply that follows is the normal one.
    const chunk = Buffer.alloc(64 * 1024, 'e');
    for (let left = config.floodBytes ?? 4 * 1024 * 1024; left > 0; left -= chunk.length) {
      try { fs.writeSync(2, chunk); } catch (error) { if (error.code !== 'EAGAIN') break; }
    }
  }

  if (config.variant === 'hang') {
    setTimeout(() => process.exit(0), SELF_LIMIT_MS);
    setInterval(() => {}, 1000);
  } else if (config.variant === 'child') {
    // With `childStdio: 'inherit'` the child holds this process's output pipes open after this process is gone.
    const stdio = config.childStdio === 'inherit' ? ['ignore', 'inherit', 'inherit'] : 'ignore';
    const child = spawn(process.execPath, [__filename, '--standin-child'], { stdio });
    child.unref();
    record({ childPid: child.pid, childStdio: config.childStdio ?? 'ignore' });
    setTimeout(() => process.exit(0), SELF_LIMIT_MS);
    setInterval(() => {}, 1000);
  } else if (config.variant === 'partial-then-hang') {
    // Some of a reply, then silence: a parse of what arrived must not be taken for a reading.
    process.stdout.write('{\n  "changes": [\n    {\n      "name": "add-ex');
    setTimeout(() => process.exit(0), SELF_LIMIT_MS);
    setInterval(() => {}, 1000);
  } else if (config.variant === 'overflow') {
    const chunk = 'x'.repeat(64 * 1024);
    let left = config.overflowBytes ?? 8 * 1024 * 1024;
    process.stdout.on('error', () => process.exit(0));
    const pump = () => {
      while (left > 0) {
        left -= chunk.length;
        if (!process.stdout.write(chunk)) { process.stdout.once('drain', pump); return; }
      }
      process.exit(0);
    };
    pump();
  } else if (config.variant === 'fail') {
    process.stderr.write('Error: synthetic failure\n');
    process.exit(1);
  } else if (config.variant === 'error-json') {
    emit(failure('Synthetic failure reported inside the reply.', 'synthetic_error'), config.errorExit ?? 1);
  } else if (args[0] === '--version' || args[0] === '-V') {
    emit(`${config.reportedVersion}\n`, 0);
  } else {
    const { set, store, root } = pinSetFor(args);
    const pin = set && fs.existsSync(path.join(config.pinsDir, set)) ? loadPin(set, args) : null;
    if (!pin) {
      emit(failure(`No pinned reply for: ${args.join(' ')}`, 'standin_no_pin'), 2);
    } else {
      const known = store ?? Object.values(config.stores)[0]; // a store read names its own store; the store list names the one given
      const bases = { '/workspace/sample': root, '<run>': cwd, '<install>': path.resolve(__dirname, '..') };
      if (known) bases['<store>'] = known.root;
      const stdout = expand(pin.stdout, bases, config.variant === 'link-form');
      if (args[0] === 'version' && stdout && typeof stdout === 'object') stdout.version = config.reportedVersion;
      emit(stdout, pin.exitCode);
    }
  }
}
