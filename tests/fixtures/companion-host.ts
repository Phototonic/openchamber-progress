import assert from 'node:assert/strict';

/** A host that keeps its hooks and transforms, so a test can see what is registered at any moment. */
export function hookedHost(directory: string) {
  const hooks = new Map<string, any[]>(), skills = new Set<string>();
  let execute: any;
  const hook = async (name: string, callback: any) => {
    hooks.set(name, [...hooks.get(name) ?? [], callback]);
    return { dispose: async () => { hooks.set(name, hooks.get(name)!.filter(h => h !== callback)); } };
  };
  const ctx: any = {
    location: { directory },
    session: { hook, get: async ({ sessionID }: any) => ({ id: sessionID, agent: 'synthetic', projectID: 'project_fixture', location: { directory } }) },
    skill: { transform: async (callback: any) => { const ids: string[] = []; callback({ add: ({ id }: any) => { assert.ok(!skills.has(id), 'a skill is registered once'); skills.add(id); ids.push(id); } }); return { dispose: async () => { for (const id of ids) skills.delete(id); } }; } },
    tool: { hook, transform: async (callback: any) => callback({ namespace() {}, add(value: any) { execute = value.execute; } }), list: async () => [] },
    rpc: { register: async () => {} },
  };
  const count = () => [...hooks.values()].reduce((n, list) => n + list.length, 0);
  return { ctx, skills, count,
    context: async () => { for (const callback of hooks.get('context') ?? []) await callback({ sessionID: 'ses_fixture', agent: 'synthetic', messages: [], system: [], tools: {} }); },
    report: async (input: unknown) => JSON.parse((await execute(input, { sessionID: 'ses_fixture', agent: 'synthetic' })).content) };
}
