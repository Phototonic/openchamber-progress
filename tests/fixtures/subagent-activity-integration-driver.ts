/** Scripted provider drives the production report tool/hooks/Store; API assertions use real auth. */
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { spawn, spawnSync } from 'node:child_process';
import { once } from 'node:events';
import { networkInterfaces } from 'node:os';
import { randomUUID } from 'node:crypto';
import { OpenCode } from '@opencode/client';
import { Store } from '../../shared/store.ts';
import { createProgressServer } from '../../service/server.ts';
import { nativeProductionViews } from '../browser/subagent-activity-native.ts';
import { nativeDelegationReporting } from './subagent-activity-delegation.ts';
import { nativeAtomicFinish } from './subagent-activity-finish.ts';
import { classifyNativeFailure, nativeFailureCheckpoint, PollTimeoutError, type NativeRequestCheckpoint } from './subagent-activity-checkpoint.ts';
import { readActivityEvents, readSettledActivityEvents } from './subagent-activity-events.ts';

const root = process.argv[2], mode = process.argv[4];
assert.match(root, /^\/tmp\/opencode\/subagent-activity-[A-Za-z0-9]+$/);
assert.notEqual(fs.readlinkSync('/proc/self/ns/net'), process.argv[3]);
assert.deepEqual(Object.keys(networkInterfaces()), ['lo']);
assert.equal(spawnSync('/usr/sbin/ip', ['route', 'show', 'default'], { encoding: 'utf8' }).stdout.trim(), '');
const env = { PATH: '/usr/bin:/bin', HOME: `${root}/home`, XDG_CONFIG_HOME: `${root}/config`, XDG_DATA_HOME: `${root}/data`, XDG_CACHE_HOME: `${root}/cache`, XDG_STATE_HOME: `${root}/state`, XDG_RUNTIME_DIR: `${root}/runtime`, TMPDIR: `${root}/tmp`, OPENCODE_PASSWORD: 'synthetic-local-only', DBUS_SESSION_BUS_ADDRESS: 'disabled:', ACTIVITY_ROOT: root, ...(process.env.ACTIVITY_WAYLAND_SOCKET?{ACTIVITY_WAYLAND_SOCKET:process.env.ACTIVITY_WAYLAND_SOCKET}:{}) };
const launch=()=>spawn(process.env.OPENCODE_BINARY!, ['serve', '--hostname', '127.0.0.1', '--port', '18767'], { cwd: `${root}/Alpha`, env, stdio: 'ignore' });
let native = launch();
fs.writeFileSync(`${root}/host-pid`, String(native.pid));
const client = OpenCode.make({ baseUrl: 'http://127.0.0.1:18767', headers: { authorization: `Basic ${Buffer.from('opencode:synthetic-local-only').toString('base64')}` } });
const location = { directory: `${root}/Alpha` };
const records = () => readActivityEvents(root);
const report: any = { mode, pass: false, isolation: { distinctNetworkNamespace: true, interfaces: ['lo'], defaultRoute: false }, checks: {} };
const wait = async (condition: () => Promise<boolean> | boolean, label: string, timeout = 20000) => {
  const end = Date.now() + timeout;
  while (Date.now() < end) { if (await condition()) return; await new Promise(r => setTimeout(r, 25)); }
  throw new PollTimeoutError(label);
};
const store = new Store(`${root}/store/progress.sqlite`); store.bindReads('source-alpha', true);
const token = randomUUID(), server = createProgressServer(store, token);
server.listen(18769, '127.0.0.1'); await once(server, 'listening');
const request = (route: string, auth = true) => fetch(`http://127.0.0.1:18769${route}`, { headers: auth ? { authorization: `Bearer ${token}` } : {} });
const read = async (route: string): Promise<any> => { const r = await request(route); assert.equal(r.status, 200); return r.json(); };
const detail = () => read('/v1/plan?source=source-alpha&plan=plan-alpha');
const jobs: Record<string, any> = {};
const labels = new Map<string, string>();
let stage = 'activation';
type RequestObservation = NativeRequestCheckpoint & { stage: string; promptStage: string; sessionID: string; reportCalls: Set<string> };
let current: RequestObservation | undefined;
const requests = new Map<string, RequestObservation>();
const waitForTerminal = async (sessionID: string) => {
  const request = requests.get(sessionID);
  const started = performance.now();
  const signal = AbortSignal.timeout(30000);
  if (request) {
    request.step = 'waiting-for-terminal';
    request.stepCompleted = false;
    request.stage = stage;
    current = request;
  }
  try {
    await client.session.wait({ sessionID }, { signal });
    if (request) request.stepCompleted = true;
  } catch (e) {
    if (request) request.waitTimedOut = signal.aborted && signal.reason?.name === 'TimeoutError';
    throw e;
  } finally {
    if (request) {
      request.elapsedMs['waiting-for-terminal'] = Math.round(performance.now() - started);
    }
  }
};
const readSnapshot = <T>(read: () => T): T => {
  const request = current?.stage === stage ? current : undefined;
  const started = performance.now();
  if (request) {
    request.step = 'snapshot-read';
    request.stepCompleted = false;
  }
  try {
    const result = read();
    if (request) request.stepCompleted = true;
    return result;
  } finally {
    if (request) request.elapsedMs['snapshot-read'] = Math.round(performance.now() - started);
  }
};
try {
  await wait(async () => { try { await client.agent.list({ location }, { signal: AbortSignal.timeout(1000) }); return records().some(e => e.type === 'registered'); } catch { return false; } }, stage);
  assert.equal((await client.credential.list()).length, 0); report.isolation.credentials = 0;
  const create = async (label: string, directory = location.directory, parentID?: any) => {
    const s = await client.session.create({ location: { directory }, agent: 'build', title: `Synthetic ${label}`, parentID, model: { providerID: 'activity-fixture', id: 'script' } }); labels.set(s.id, label); return s;
  };
  const a = await create('A'), b = await create('B'); await create('Beta', `${root}/Beta`);
  const runQuery=new URLSearchParams({storeId:store.list().storeId,binding:JSON.stringify({sourceId:'source-alpha',verified:true}),source:'source-alpha',root:a.id,plan:'plan-alpha',cleanupRev:'0'});
  const runs=()=>read(`/v1/subagent-runs?${runQuery}`);
  let generation = 0;
  const stageRequests = new Map<string, number>();
  const prompt = async (sessionID: any, calls: any[], ended = true) => {
    current = undefined;
    jobs[sessionID] = { generation: String(++generation), calls }; fs.writeFileSync(`${root}/jobs.json`, JSON.stringify(jobs));
    const started = performance.now();
    const requestInStage = (stageRequests.get(stage) ?? 0) + 1;
    stageRequests.set(stage, requestInStage);
    const observation: RequestObservation = {
      request: generation, requestInStage, step: 'prompt-sent', stepCompleted: false,
      sentAt: Date.now(), elapsedMs: {}, stage, promptStage: stage, sessionID,
      reportCalls: new Set(calls.filter(call => call.tool === 'agent_progress_report').map(call => call.id)),
    };
    requests.set(sessionID, observation);
    current = observation;
    try {
      await client.session.prompt({ sessionID, text: 'Synthetic production regression input.' });
      observation.stepCompleted = true;
    } finally { observation.elapsedMs['prompt-sent'] = Math.round(performance.now() - started); }
    if (ended) await waitForTerminal(sessionID);
  };
  const reportTool = async (input: any) => {
    const id = `report-${generation + 1}`;
    await prompt(a.id, [{ id, tool: 'agent_progress_report', input }]);
    assert.ok(records().some(e => e.type === 'report-reply' && e.callID === id && e.status === 'completed' && !e.error), 'real report tool succeeded');
  };
  const spawnCall = (id: string, extra: any = {}) => ({ id, input: { agent: 'restricted-worker', description: `Synthetic ${id}`, prompt: `Synthetic fixed ${id} work.`, ...extra } });
  const childFor = (id: string) => records().find(e => e.type === 'after' && e.callID === id)?.childID;
  stage = 'start';
  await reportTool({ op: 'start', plan: 'plan-alpha', title: 'Synthetic native coordination', oid: 'start-1', rev: 0, items: Array.from({ length: 7 }, (_, i) => ({ id: `task-${i + 1}`, title: `Synthetic task ${i + 1}`, kind: 'task', status: i === 0 ? 'working' : 'pending' })) });
  const initial = await detail(); assert.equal(initial.plan.revision, 1);
  stage = 'unassigned-child';
  await prompt(a.id, [spawnCall('unassigned')]); const c2 = childFor('unassigned'); assert.ok(c2); labels.set(c2, 'C2');
  stage='native-foreground-run-projection';
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='unassigned'&&r.ran.state==='succeeded'),'native-foreground-terminal',2000);
  assert.equal((await read(`/v1/plans?session=${c2}`)).data.length, 0);
  // Two kinds of host. One waits for a child unless told otherwise, and stops it with its parent. From OpenCode 2.3.0 every child
  // is detached: its dispatch returns `running` at once, it outlives an interrupted parent, and its end wakes the parent.
  const detached = records().find(e => e.type === 'after' && e.callID === 'unassigned')!.outputStatus === 'running';
  report.checks.childrenDetached = detached;
  const ended = async (call: string) => {
    // Any plan's run, so not the plan-scoped list.
    await wait(() => !!store.db.prepare("SELECT 1 FROM runs_rows WHERE call=? AND json_extract(payload,'$.ran.state') IN('succeeded','failed','interrupted')").get(call), `${call}-ended`);
    await client.session.wait({ sessionID: childFor(call) }, { signal: AbortSignal.timeout(15000) });
  };
  stage = 'wide-parallel';
  const wide = Array.from({ length: 5 }, (_, i) => `wide-${i + 1}`);
  await prompt(a.id, wide.map(id => spawnCall(id)));
  await wait(async () => { const data = (await runs()).data; return wide.every(id => data.some((r: any) => r.dispatch?.callId === id && r.childSessionId === childFor(id) && r.ran.state === 'succeeded')); }, 'wide-parallel-recorded');
  assert.equal((await runs()).capture.loss, false); report.checks.everyParallelChildRecorded = true;
  assert.ok(records().some(e => e.type === 'context' && e.sessionID === c2 && e.reportTool === false));
  await prompt(c2, [{ id: 'restricted-report-attempt', tool: 'agent_progress_report', input: { op: 'change', plan: 'plan-alpha', oid: 'restricted-change', rev: 1, changes: [{ id: 'task-1', status: 'done' }] } }]);
  assert.equal((await detail()).plan.revision, 1);
  assert.ok(!records().some(e => e.type === 'report-reply' && e.callID === 'restricted-report-attempt' && e.status === 'completed'));
  report.checks.restrictedNoReportAndNoMembership = true;
  stage = 'explicit-link';
  await prompt(a.id, [spawnCall('explicit-child')]); const c1 = childFor('explicit-child'); assert.ok(c1); labels.set(c1, 'C1');
  await reportTool({ op: 'link', plan: 'plan-alpha', oid: 'explicit-link', rev: 1, child: c1, assign: ['task-1'] });
  assert.equal((await detail()).items.data[0].assignmentBinding, undefined);
  report.checks.explicitLink = true;
  stage = 'declaration';
  const baseline = await detail();
  await reportTool({ op: 'delegate', plan: 'plan-alpha', oid: 'declare-sequential', rev: 2, assign: ['task-2'] });
  assert.equal((await detail()).plan.revision, 2);
  stage = 'sequential-spawn';
  await prompt(a.id, [spawnCall('sequential', mode === 'builtin' ? { sessionID: c1 } : {})]); const bound = childFor('sequential'); assert.ok(bound); labels.set(bound, bound === c1 ? 'C1-bound' : 'C3-bound');
  if (mode === 'builtin') assert.equal(bound, c1);
  await wait(async () => (await detail()).plan.revision === 3, 'binding-commit');
  const assigned = await detail();
  assert.equal(assigned.items.data[0].assigneeSessionId, c1);
  assert.equal(assigned.items.data[1].assigneeSessionId, bound);
  const provenance = assigned.items.data[1].assignmentBinding;
  assert.equal(provenance.childSessionId, bound); assert.equal(provenance.coordinatorSessionId, a.id); assert.equal(provenance.callId, 'sequential'); assert.equal(provenance.boundRevision, 3);
  assert.equal(assigned.items.data.filter((i: any) => i.assignmentBinding).length, 1);
  if (mode === 'builtin') assert.deepEqual(assigned.links, [{ sessionId: c1, itemIds: ['task-1', 'task-2'] }]);
  report.checks.additiveBinding = mode === 'builtin' ? 'same verified child retains explicit task-1 and gains declared task-2' : 'fresh verified child gains task-2; existing child/task-1 link retained';
  const facts = (d: any) => d.items.data.map(({ assigneeSessionId, assignmentBinding, ...i }: any) => i);
  assert.deepEqual(facts(assigned), facts(baseline)); assert.deepEqual(assigned.plan.counts, baseline.plan.counts); assert.equal(assigned.plan.reportedAt, baseline.plan.reportedAt);
  assert.ok(assigned.contributions.data.filter((c: any) => c.revision === 3).every((c: any) => c.itemIds.length === 0 && c.reporterSessionId === a.id));
  assert.equal((await request('/health', false)).status, 401); assert.equal((await read('/health')).schemaVersion, 2);
  assert.equal((await read(`/v1/plans?session=${a.id}`)).data.length, 1); assert.equal((await read(`/v1/plans?session=${bound}`)).data.length, 1); assert.equal((await read(`/v1/plans?session=${b.id}`)).data.length, 0);
  report.checks.sequentialExactlyOneProvenanceAndNoProgressChange = true;
  report.checks.authenticatedAPIAndMembership = true;
  report.apiProof = { authenticatedHealth: true, unauthenticatedStatus: 401, source: 'source-alpha', plan: 'plan-alpha', revision: 3, boundTask: 'task-2', boundChild: bound === c1 ? 'C1' : 'C3', declaringCoordinator: 'A', call: 'sequential', provenanceCount: 1, statusesReportersCountsAndReportedAtUnchanged: true, membership: { A: 1, assignedChild: 1, C2: 0, unrelatedB: 0 } };
  stage = 'resume';
  const beforeResume = await detail();
  await prompt(a.id, [spawnCall('resume', { sessionID: bound })]);
  const resumed = childFor('resume');
  if (mode === 'builtin') assert.equal(resumed, bound);
  else assert.ok(!resumed, 'slim immediate pre-acknowledgement resume remains refused');
  assert.deepEqual((await detail()).links, beforeResume.links);
  assert.equal((await detail()).plan.revision, 3);
  report.checks.resume = mode === 'builtin' ? 'same native ID; no duplicate/transfer' : 'native pre-ack refusal; no binding or transfer; post-ack untested';
  stage = 'parallel';
  await reportTool({ op: 'delegate', plan: 'plan-alpha', oid: 'declare-parallel', rev: 3, assign: ['task-3'] });
  await prompt(a.id, [spawnCall('parallel-one'), spawnCall('parallel-two')]);
  assert.ok(childFor('parallel-one') && childFor('parallel-two'));
   await wait(async()=>(await detail()).plan.revision===4,'parallel-first-dispatch-bind');
   const admitted=store.db.prepare("SELECT call FROM runs_rows WHERE call IN('parallel-one','parallel-two') ORDER BY rowid LIMIT 1").get()!;
   assert.equal((await detail()).items.data[2].assignmentBinding.callId,admitted.call);report.checks.parallelFirstAdmittedBinds=true;
  stage = 'error';
   await reportTool({ op: 'delegate', plan: 'plan-alpha', oid: 'declare-error', rev: 4, assign: ['task-4'] });
  await prompt(a.id, [spawnCall('error', { agent: 'nonexistent-synthetic-agent' })]);
  assert.ok(records().some(e => e.type === 'after' && e.callID === 'error' && e.status === 'error'));
   assert.equal((await detail()).plan.revision, 4); report.checks.errorNoBind = true;
  stage = 'wrong-parent';
   await reportTool({ op: 'delegate', plan: 'plan-alpha', oid: 'declare-wrong', rev: 4, assign: ['task-5'] });
  await prompt(b.id, [spawnCall('wrong-parent')]);
   assert.equal((await detail()).plan.revision, 4);
   await reportTool({ op: 'delegate', plan: 'plan-alpha', oid: 'cancel-wrong', rev: 4, assign: [] });
  report.checks.wrongCallerNoBind = true;
  stage = 'synthetic-wrong-output';
  fs.writeFileSync(`${root}/wrong-child`, b.id);
   await reportTool({ op: 'delegate', plan: 'plan-alpha', oid: 'declare-wrong-output', rev: 4, assign: ['task-5'] });
  await prompt(a.id, [spawnCall('fault-wrong-output')]);
  assert.ok(records().some(e => e.type === 'synthetic-result-fault'));
  assert.equal(childFor('fault-wrong-output'), b.id);
   assert.equal((await detail()).plan.revision, 4);
  report.checks.syntheticWrongReturnedNativeRootNoBind = true;
  stage = 'cancel';
   await reportTool({ op: 'delegate', plan: 'plan-alpha', oid: 'declare-cancel', rev: 4, assign: ['task-6'] });
  await prompt(a.id, [spawnCall('cancelled', { agent: 'slow-worker' })], false);
  await wait(() => records().some(e => e.type === (detached ? 'after' : 'before') && e.callID === 'cancelled'), 'cancel-before');
  // A returned dispatch has bound its task, as any other; a dispatch stopped before it returned binds nothing.
  const bindings = detached ? 5 : 4;
  if (detached) await wait(async () => (await detail()).plan.revision === bindings, 'cancel-bound-before');
  await client.session.interrupt({ sessionID: a.id, resume: false });
  if (detached) {
    await waitForTerminal(a.id);
    const kept = (await runs()).data.find((r: any) => r.dispatch?.callId === 'cancelled');
    assert.equal(kept.ran.state, 'running', 'the child outlives its interrupted parent'); assert.equal(kept.childSessionId, childFor('cancelled'));
    fs.writeFileSync(`${root}/release`, 'release'); await ended('cancelled');
    assert.equal((await runs()).data.find((r: any) => r.dispatch?.callId === 'cancelled').ran.state, 'succeeded');
    const task = (await detail()).items.data[5];
    assert.equal(task.assigneeSessionId, childFor('cancelled'), 'and keeps its task'); assert.equal(task.assignmentBinding.callId, 'cancelled');
    report.checks.nativeInterruptedParentKeepsChildAndTask = true;
  } else {
    fs.writeFileSync(`${root}/release`, 'release'); await waitForTerminal(a.id);
    report.checks.nativeCancelNoBind = true;
  }
  assert.equal((await detail()).plan.revision, bindings);
  const n1 = await create('N1-api-fixture', location.directory, c1);
  const final = await detail();
  assert.deepEqual(facts(final), facts(initial));
   assert.deepEqual((await read('/v1/history?source=source-alpha&plan=plan-alpha')).data.map((r: any) => r.revision), Array.from({ length: bindings }, (_, i) => i + 1));
  assert.equal((await read(`/v1/plans?session=${n1.id}`)).data.length, 0);
  report.checks.finalNoProgressOrDiscoveryMembershipChange = true;
  stage='recorded-native-runs';
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='unassigned'&&r.ran.state==='succeeded'),'native-foreground-terminal');
  const foreground=(await runs()).data.find((r:any)=>r.dispatch?.callId==='unassigned');assert.equal(foreground.ran.provenance,'native-event');assert.ok(foreground.ran.endedAt>=foreground.ran.startedAt);assert.equal(foreground.claimed,null);report.checks.nativeForegroundPersisted=true;
  stage='native-child-handoff';
  await prompt(a.id,[spawnCall('reported-child',{agent:'reporting-worker'})]);
  const reportingChild = childFor('reported-child');
  assert.ok(reportingChild, 'reported-child returned its child identity');
  labels.set(reportingChild, 'reporting-child');
  await wait(async() => (await runs()).data.some((r: any) =>
    r.dispatch?.callId === 'reported-child' && r.childSessionId === reportingChild &&
    r.claimed?.sessionId === reportingChild && r.claimed.outcome === 'done' && r.ran.state === 'succeeded'),
  'native-registered-handoff');
  assert.ok(records().some(e => e.type === 'report-reply' && e.callID === 'child-handoff' &&
    e.sessionID === reportingChild && e.status === 'completed' && e.handoff && !e.error));
  report.checks.nativeRegisteredPlanFreeHandoff = true;
  stage='native-background-terminal';fs.rmSync(`${root}/release`,{force:true});
  await prompt(a.id,[spawnCall('background-finish',{agent:'slow-worker',background:true})]);
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='background-finish'&&r.ran.state==='running'),'native-background-running');
  fs.writeFileSync(`${root}/release`,'release');
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='background-finish'&&r.ran.state==='succeeded'),'native-post-return-terminal');report.checks.nativeBackgroundPostReturnSucceeded=true;
  stage='native-failure';await prompt(a.id,[spawnCall('failed-child',{agent:'failing-worker',background:true})]);
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='failed-child'&&r.ran.state==='running'),'native-failure-running');fs.writeFileSync(`${root}/release-failure`,'release');
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='failed-child'&&r.ran.state==='failed'),'native-failed-outcome');report.checks.nativeFailureDistinct=true;
  stage='native-interruption';fs.rmSync(`${root}/release`,{force:true});await prompt(a.id,[spawnCall('interrupted-child',{agent:'slow-worker',background:true})]);
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='interrupted-child'&&r.ran.state==='running'),'native-interrupt-running');
  const interrupted=childFor('interrupted-child');assert.ok(interrupted);await client.session.interrupt({sessionID:interrupted,resume:false});fs.writeFileSync(`${root}/release`,'release');
  await wait(async()=>(await runs()).data.some((r:any)=>r.dispatch?.callId==='interrupted-child'&&r.ran.state==='interrupted'),'native-interrupted-outcome');report.checks.nativeInterruptionDistinct=true;
  stage='native-metadata-reconciliation';
  const response=await fetch('http://127.0.0.1:18769/v1/subagent-runs/reconcile',{method:'POST',headers:{authorization:`Bearer ${token}`,'content-type':'application/json'},body:JSON.stringify({storeId:store.list().storeId,binding:{sourceId:'source-alpha',verified:true},source:'source-alpha',root:a.id})});assert.equal(response.status,200);
  await wait(async()=>['complete','partial'].includes((await runs()).recovery.state),'native-companion-reconciliation');report.checks.nativeMetadataOnlyRecovery=true;
  const archive=store.db.prepare('SELECT payload FROM runs_rows').all().map(r=>String(r.payload)).join('');assert.ok(!archive.includes('Synthetic fixed response.'));assert.ok(!archive.includes('Synthetic production regression input.'));assert.ok(!archive.includes('Synthetic provider failure'));report.checks.noPromptOutputRawErrorRetention=true;
  assert.deepEqual(facts(await detail()),facts(initial));
   if (mode === 'builtin'&&process.env.SUBAGENT_ACTIVITY_BACKEND_ONLY!=='1') {
    stage = 'native-production-views'; report.nativeUI = {};
    await nativeProductionViews(root, env, { a: a.id, b: b.id, c1, c2, bound, n1: n1.id, reportingChild }, report.nativeUI, {
      start: async () => {
        fs.rmSync(`${root}/release`, { force: true });
        jobs[bound] = { generation: 'native-renewal', hold: true }; fs.writeFileSync(`${root}/jobs.json`, JSON.stringify(jobs));
        await client.session.prompt({ sessionID: bound, text: 'Synthetic native activity renewal.' });
      },
      stop: async () => { fs.writeFileSync(`${root}/release`, 'release'); await client.session.wait({ sessionID: bound }, { signal: AbortSignal.timeout(30000) }); },
    });
  }
  assert.equal((await detail()).plan.revision, bindings);
  stage='native-producer-restart';
  await reportTool({op:'delegate',plan:'plan-alpha',oid:'restart-intent',rev:bindings,assign:['task-4']});
  const registered=records().filter(e=>e.type==='registered').length;
  const exited=once(native,'exit');native.kill('SIGTERM');await exited;
  native=launch();fs.writeFileSync(`${root}/host-pid`,String(native.pid));
  await wait(async()=>{try{await client.agent.list({location},{signal:AbortSignal.timeout(1000)});return records().filter(e=>e.type==='registered').length>registered;}catch{return false;}},'native-reload-ready');
  await prompt(a.id,[spawnCall('after-restart')]);await wait(async()=>(await detail()).plan.revision===bindings+1,'native-restart-intent-binds');
  assert.equal((await detail()).items.data[3].assignmentBinding.callId,'after-restart');assert.deepEqual(facts(await detail()),facts(initial));report.checks.nativeRestartDurableIntentAndProgressUnchanged=true;
  stage='assigned-child-reporting';
  const reportingPlan='reporting-demo';
  const reportingDetail=()=>readSnapshot(()=>store.detail('source-alpha',reportingPlan));
  await reportTool({op:'start',plan:reportingPlan,oid:'reporting-start',rev:0,title:'Synthetic reporting',items:['task-a','task-b','task-c'].map(id=>({id,title:id,kind:'task'}))});
  const directChildren:string[]=[];
  for(const [index,task] of ['task-a','task-b'].entries()){
    const rev=reportingDetail().plan.revision,call=`assigned-reporter-${index}`;
    await reportTool({op:'delegate',plan:reportingPlan,oid:`declare-reporter-${index}`,rev,assign:[task]});
    jobs.firstReportingCall={id:`pre-binding-${index}`,tool:'agent_progress_report',input:{op:'change',plan:reportingPlan,oid:`early-${index}`,rev,changes:[{id:task,status:'working'}]}};
    await prompt(a.id,[spawnCall(call,{agent:'reporting-worker'})]);
    delete jobs.firstReportingCall;
    await wait(()=>reportingDetail().plan.revision===rev+1,'reporting-binding');
    if(detached)await ended(call);
    // A detached child races its own binding: too early it has no assignment, just after it the revision it knows is stale.
    const early=records().find(e=>e.type==='report-reply'&&e.callID===`pre-binding-${index}`)?.error;
    assert.ok(early==='assignment'||detached&&early==='conflict',`first execution is refused: ${early}`);
    const child=childFor(call);assert.ok(child);directChildren.push(child);
    assert.equal(reportingDetail().items.data.find(i=>i.id===task)!.status,'pending','pre-binding first execution fabricates no task report');
  }
  const invokeChild=async(child:string,input:any,id:string,error?:string)=>{
    await prompt(child,[{id,tool:'agent_progress_report',input}]);
    const reply=records().filter(e=>e.type==='report-reply'&&e.callID===id).at(-1);assert.ok(reply?.parsed);assert.equal(reply.error,error);
    if(input.op==='handoff'&&!error){assert.equal(reply.handoff,true);assert.equal(reply.taskRev,input.taskUpdate.rev+1);}
  };
  for(const [index,child] of directChildren.entries()){
    const task=index===0?'task-a':'task-b';
    const rev=reportingDetail().plan.revision;
    await invokeChild(child,{op:'read',plan:reportingPlan},`direct-read-${index}`);
    assert.ok(records().some(e=>e.type==='dispatch'&&e.sessionID===child&&e.calls?.includes(`direct-read-${index}`)&&e.assignedBrief));
    await invokeChild(child,{op:'change',plan:reportingPlan,oid:`working-${index}`,rev,changes:[{id:task,status:'working'}]},`direct-working-${index}`);
    assert.equal(reportingDetail().items.data.find(i=>i.id===task)!.status,'working');
    await invokeChild(child,{op:'change',plan:reportingPlan,oid:`unassigned-${index}`,rev:rev+1,changes:[{id:'task-c',status:'done'}]},`refuse-unassigned-${index}`,'assignment');
    await invokeChild(child,{op:'change',plan:reportingPlan,oid:`stale-${index}`,rev,changes:[{id:task,status:'done'}]},`refuse-stale-${index}`,'conflict');
    const final={op:'handoff',oid:`combined-${index}`,summary:'Synthetic explicit final report',outcome:index===0?'done':'partial',taskUpdate:{plan:reportingPlan,rev:rev+1,changes:[{id:task,status:index===0?'done':'blocked',...(index===1?{blocker:{reason:'Needs a format decision',nextAction:'Choose a format'}}:{})}]}};
    await invokeChild(child,final,`direct-final-${index}`);
    await invokeChild(child,final,`direct-retry-${index}`);
    assert.equal(reportingDetail().plan.revision,rev+2);
  }
  const reported=reportingDetail();assert.deepEqual(reported.items.data.map(i=>i.status),['done','blocked','pending']);
  assert.ok(reported.contributions.data.filter(c=>c.itemIds.length).every(c=>c.mode==='direct'&&directChildren.includes(c.reporterSessionId)&&c.attributedSessionId===c.reporterSessionId));
  report.checks.postBindingDirectWorkingDoneBlocked=true;report.checks.postBindingBriefAtOutgoingBoundary=true;report.checks.combinedReplayNoExtraRevision=true;report.checks.preBindingNoProgress=true;report.checks.unassignedAndStaleRefused=true;
  stage='native-delegation-reporting';
  if(mode==='builtin')await nativeDelegationReporting({root,client,store,coordinator:a.id,jobs,records,prompt,reportTool,spawnCall,childFor,wait,waitForTerminal,detached,ended,checks:report.checks,stage:value=>{stage=value;}});
  await nativeAtomicFinish({store,coordinator:a.id,records,prompt,readSnapshot,checks:report.checks,stage:value=>{stage=value;}});
  report.pass = !report.nativeUI?.defects?.length;
  if (!report.pass) report.failure = { stage: 'native-production-views', kind: 'production-ui-defect' };
} catch (e) {
  const failedAt = Date.now();
  const request = current?.stage === stage ? current : undefined;
  let replyAt: number | undefined;
  if (request?.reportCalls.size) {
    // The receipt may already exist even if session.wait rejected. A missing
    // or unreadable observer record must not mask the original failure.
    try {
      replyAt = records().find(r => r.type === 'report-reply' && r.sessionID === request.sessionID &&
        request.reportCalls.has(r.callID) && r.replyAt >= request.sentAt && r.replyAt <= failedAt)?.replyAt;
    } catch {}
  }
  report.failure = {
    stage, kind: e instanceof assert.AssertionError ? 'assertion' : 'bounded-runtime-operation',
    detail: e instanceof assert.AssertionError ? e.operator : undefined,
    error: classifyNativeFailure(e, request && !request.stepCompleted ? request.step : undefined, request?.waitTimedOut),
    checkpoint: request && { promptStage: request.promptStage, ...nativeFailureCheckpoint(request, replyAt) },
  };
} finally {
  const runRows=store.db.prepare("SELECT call,json_extract(payload,'$.ran.state') AS state,json_extract(payload,'$.ran.dispatchState') AS disposition,json_extract(payload,'$.ran.sequence') AS sequence FROM runs_rows WHERE message IS NOT NULL").all();
  server.closeAllConnections(); await new Promise<void>(resolve => server.close(() => resolve())); store.close();
  if (native.exitCode === null && !native.signalCode) { const exit = once(native, 'exit'); native.kill('SIGTERM'); const timer = setTimeout(() => native.kill('SIGKILL'), 5000); try { await exit; } finally { clearTimeout(timer); } }
  report.hostStopped = native.exitCode !== null || native.signalCode !== null;
  const settledRecords = readSettledActivityEvents(root, report);
  report.runDiagnostics = { rows: runRows, shapes: settledRecords.filter(e => e.type === 'native-shape') };
  report.eventCounts = Object.fromEntries(['before', 'after', 'report-reply', 'disposed', 'unexpected-http', 'subscription-failed'].map(type => [type, settledRecords.filter(e => e.type === type).length]));
  report.reportReplies = settledRecords.filter(e => e.type === 'report-reply').map(({ sessionID, replyAt: _replyAt, ...e }) => ({ ...e, session: labels.get(sessionID) ?? 'other' }));
  report.delegationResults = settledRecords.filter(e => e.type === 'before' || e.type === 'after').map(e => ({ stage: e.type, call: e.callID, status: e.status, child: e.childID ? labels.get(e.childID) ?? 'other-native-child' : undefined, verifiedParent: e.native?.parentID === e.sessionID, errorClass: e.errorClass }));
  fs.writeFileSync(`${root}/report.json`, JSON.stringify(report));
}
if (!report.pass) process.exitCode = 1;
