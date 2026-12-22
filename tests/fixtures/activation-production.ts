/** Production plugin through the installed adapter; fake host, real SQLite. */
import fs from 'node:fs';
import { randomUUID } from 'node:crypto';
import { Effect, DateTime, Stream } from 'effect';
import { fromPromise } from '@opencode/plugin/promise/adapter';
import plugin from '../../plugin/index.ts';
import { createManagedBindingDirectory, managedSourceRoots, publishPrivateJson } from '../../shared/managed-binding.ts';
import type { Binding } from '../../shared/binding.ts';
import { Store } from '../../shared/store.ts';
import { RELEASE } from '../../shared/release.ts';

type Callback = (event: any) => Effect.Effect<void>;
export async function activationFixture(run: (fixture: any) => Promise<void>, verified = true) {
  const root = fs.mkdtempSync('/tmp/opencode/agent-progress-activation-unit-');
  const saved = new Map<string, string | undefined>();
  let store: Store | undefined;
  try {
    const env = { HOME: `${root}/home`, XDG_CONFIG_HOME: `${root}/config`, XDG_DATA_HOME: `${root}/data`, XDG_STATE_HOME: `${root}/state`, XDG_CACHE_HOME: `${root}/cache`, XDG_RUNTIME_DIR: `${root}/runtime` };
    for (const dir of ['home', 'config/opencode', 'data/opencode', 'state', 'cache', 'runtime', 'project', 'store']) fs.mkdirSync(`${root}/${dir}`, { recursive: true, mode: 0o700 });
    const source = { id: randomUUID(), ...managedSourceRoots(env), verified };
    store = new Store(`${root}/store/progress.sqlite`, { create: true });
    store.registerSource(source);
    const binding: Binding = { protocolVersion: 2, schemaVersion: 2, installId: randomUUID(), version: RELEASE, database: store.file, storeId: store.list().storeId, source };
    publishPrivateJson(createManagedBindingDirectory(env), binding);
    for (const [name, value] of Object.entries({ ...env, AGENT_PROGRESS_BINDING: undefined, OPENCODE_CONFIG_DIR: undefined, OPENCODE_DB: undefined })) {
      saved.set(name, process.env[name]); if (value === undefined) delete process.env[name]; else process.env[name] = value;
    }
    const hooks = new Map<string, Callback>();
    const listeners = new Map<string, Set<Callback>>();
    const tools = new Map<string, any>();
    const permissions: any[] = [];
    let lookupCount = 0, closed = false, cleanup: any;
    const info = (id: string) => ({ id, agent: 'coordinator-x', projectID: 'fixture-project', location: { directory: `${root}/project` }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: DateTime.makeUnsafe(0), updated: DateTime.makeUnsafe(0) } });
    const f: any = { root, binding, store, hooks, tools, permissions, info, lookup: async (id: string) => info(id), worktrees: async () => [{ directory: `${root}/project` }, { directory: `${root}/sibling` }], denyRead: false, get lookupCount() { return lookupCount; } };
    const registration = () => ({ dispose: Effect.void });
    const hook = (domain: string) => (name: string, callback: Callback) => Effect.gen(function* () {
      // Host registrations are additive: delegation and file hints observe the
      // same after event independently. A single-slot fake silently loses hints.
      const key = `${domain}:${name}`;
      const callbacks = listeners.get(key) ?? new Set<Callback>();
      listeners.set(key, callbacks); callbacks.add(callback);
      hooks.set(key, event => Effect.forEach([...callbacks], cb => cb(event), { discard: true }));
      const dispose = Effect.sync(() => {
        callbacks.delete(callback);
        if (!callbacks.size) { listeners.delete(key); hooks.delete(key); }
      });
      yield* Effect.addFinalizer(() => dispose); return { dispose };
    });
    const domains: Record<string, any> = {
      location: { directory: `${root}/project` },
      event: { subscribe: () => Stream.empty },
      worktree: { list: (input: any) => Effect.tryPromise({ try: () => f.worktrees(input), catch: error => error }) },
      session: { hook: hook('session'), get: ({ sessionID }: any) => Effect.tryPromise({ try: async () => { lookupCount++; return f.lookup(sessionID); }, catch: error => error }) },
      tool: { hook: hook('tool'), transform: (callback: any) => Effect.sync(() => { callback({ namespace() {}, add(value: any) { tools.set('agent_progress_report', value); } }); return registration(); }), list: () => Effect.succeed([...tools].map(([id, value]) => ({ id, ...value }))) },
      skill: { transform: (callback: any) => Effect.sync(() => { callback({ add(value: any) { f.skill = value; } }); return registration(); }) },
      permission: { assert: (input: any) => Effect.tryPromise({ try: async () => { permissions.push(input); if (f.denyRead) throw new Error('synthetic denied read'); }, catch: error => error }) },
      rpc: Object.assign(() => {}, { register: () => Effect.succeed({ dispose: Effect.void, events: { emit: () => Effect.void } }) }),
    };
    const unused: any = new Proxy(() => {}, { get: () => unused });
    // The adapter reads every host method up front, including ones the companion never calls.
    const partial = (domain: any) => new Proxy(domain, { get: (target, key) => key in target ? target[key] : unused });
    const host: any = new Proxy({}, { get: (_, name) => domains[String(name)] ? partial(domains[String(name)]) : unused });
    f.dispose = async () => { if (!closed) { closed = true; await cleanup?.(); } };
    const adapted = fromPromise({ ...plugin, async setup(ctx) {
      cleanup = await plugin.setup(ctx);
      f.reload = async () => { await f.dispose(); closed = false; cleanup = await plugin.setup(ctx); };
      return f.dispose;
    } });
    const deliver = (key: string, event: any) => Effect.runPromise(hooks.get(key)!(event));
    f.after = (event: any) => deliver('tool:execute.after', event);
    f.before = (event: any) => deliver('tool:execute.before', event);
    f.afterReverse = (event: any) => Effect.runPromise(Effect.forEach([...listeners.get('tool:execute.after')!].reverse(), cb => cb(event), { discard: true }));
    // Invoke the production advisory owner alone when proving it cannot write;
    // the independent run recorder intentionally persists real dispatch facts.
    f.afterHint = (event: any) => Effect.runPromise([...listeners.get('tool:execute.after')!][0](event));
    f.context = (event: any) => deliver('session:context', event);
    f.report = async (value: any, sessionID = 'ses_M') => {
      const result = await Effect.runPromise(tools.get('agent_progress_report').execute(value, { sessionID, agent: 'coordinator-x', messageID: 'msg_report', id: 'call_report', progress: () => Effect.void }) as Effect.Effect<any>);
      return JSON.parse(result.content);
    };
    await Effect.runPromise(Effect.scoped(Effect.gen(function* () { yield* adapted.effect(host); yield* Effect.promise(() => run(f)); })));
  } finally {
    store?.close();
    for (const [name, value] of saved) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
    fs.rmSync(root, { recursive: true, force: true });
  }
}

let turns = 0;
/** Each call is a new conversation turn: a distinct user message, so delivered notes of an earlier call stay with that call's own message. */
export const activationContext = (sessionID = 'ses_M', available = true): any => ({ sessionID, agent: 'coordinator-x', model: { providerID: 'fixture', id: 'script' }, system: [{ type: 'text', text: 'Other system section' }], messages: [{ role: 'user', content: [{ type: 'text', text: `Make a plan (turn ${++turns})` }] }], tools: available ? { agent_progress_report: { description: 'fixture', input: {} } } : {}, options: { temperature: 0.2 } });
/**
 * Text the companion added to the latest message of this request: every
 * text part after the original content of a user message, or the parts appended
 * to the content of the last tool result of a tool message. Empty when nothing
 * was added.
 */
export function requestNote(context: any, original = 1): string {
  const message = context.messages?.at(-1);
  if (!message || !Array.isArray(message.content)) return '';
  if (message.role === 'user') return message.content.slice(original).map((part: any) => part.text).join('\n\n');
  if (message.role === 'tool') {
    const result = message.content.findLast((part: any) => part.type === 'tool-result')?.result;
    if (result?.type === 'content') return result.value.slice(original).map((part: any) => part.text).join('\n\n');
  }
  return '';
}
export function writeEvent(file = 'docs/plans/search.md', id = 'call_write', sessionID = 'ses_M'): any {
  return { tool: 'write', sessionID, agent: 'coordinator-x', messageID: 'msg_write', id, input: { path: file, content: 'Incomplete synthetic draft' }, status: 'completed', result: { output: { operation: 'write', target: `/fixture/${file}`, resource: file, existed: false } } };
}
/** The same successful calls as OpenCode 2.3.0 and later deliver them: one fixed line, and the diff in `metadata` for an edit. */
export function lineWriteEvent(file = 'docs/plans/search.md', id = 'call_line', verb: 'Created' | 'Wrote' = 'Created'): any {
  const line = `${verb} file successfully: ${file}`;
  return { ...writeEvent(file, id), codemode: false, result: { output: line, content: [{ type: 'text', text: line }] } };
}
export function lineEditEvent(file = 'docs/plans/search.md', id = 'call_line_edit', replacements = 1): any {
  const line = `Edited ${file} (${replacements} replacement${replacements === 1 ? '' : 's'})`;
  return { ...writeEvent(file, id), tool: 'edit', input: { path: file, oldString: 'a', newString: 'b' }, codemode: false,
    result: { output: line, content: [{ type: 'text', text: line }], metadata: { files: [{ file, patch: '', status: 'modified', additions: 1, deletions: 1 }] } } };
}
