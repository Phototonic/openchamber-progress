import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import {isolatedEnvironment} from '../fixtures/managed.ts';
import {nativeService,NativeHarnessError,nativeHarnessCode,type Observation} from '../fixtures/windows-service-driver.ts';

test('native observer counts every process launch and legacy read of a worker, separately from health',{skip:process.platform==='win32',timeout:15000},async()=>{
  const root=fs.mkdtempSync('/tmp/opencode/native-observer-'),observations:Observation[]=[];
  const service=await nativeService(isolatedEnvironment(root),o=>observations.push(o),'tests/fixtures/windows-observer-probe.mjs');
  try{
    const request=await service.request('/v1/setup/managed-step',{},'probe',{expectedStatus:200,maxSpawns:2});
    assert.equal(request.counts.queries,2,'both real failed launch attempts count');assert.equal(request.counts.legacyReads,1);assert.equal(request.counts.workers,1);
    const health=await service.request('/health',undefined,'probe-health',{expectedStatus:200});
    assert.equal(health.counts.queries,0);assert.equal(health.counts.legacyReads,0);assert.equal(health.counts.workers,0);
    // The driver's default is zero launches: an unexpected one fails the request.
    await assert.rejects(service.request('/v1/setup/managed-step',{},'unexpected-launch',{expectedStatus:200}),{code:'native-assertion-failed'});
  }finally{await service.stop();fs.rmSync(root,{recursive:true,force:true});}
});

test('observer attributes a main-thread launch to its request, not to a worker',{skip:process.platform==='win32',timeout:15000},async()=>{
  const root=fs.mkdtempSync('/tmp/opencode/native-observer-main-'),observations:Observation[]=[];
  const service=await nativeService(isolatedEnvironment(root),o=>observations.push(o),'tests/fixtures/windows-observer-probe.mjs');
  try{
    await assert.rejects(service.request('/v1/setup/managed-step',{mainThread:true},'main-thread',{limitMs:1500}),{code:'native-assertion-failed'});
    const observed=observations.find(o=>o.phase==='main-thread')!;
    assert.equal(observed.counts.queries,1);assert.equal(observed.counts.workers,0);
    assert.ok(observed.counts.elapsedMs<1500);
  }finally{await service.stop();fs.rmSync(root,{recursive:true,force:true});}
});

test('native trace names the failed source registration after a 200 expectation, without private content',{timeout:15000},async t=>{
  const logs:string[]=[];
  t.mock.method(console,'log',(line:string)=>logs.push(line));
  const service=await nativeService({},()=>{},'tests/fixtures/windows-observer-probe.mjs');
  try{
    const route='/v1/setup/managed-step';
    const expected=await service.request(route,{expectation:true},'fresh-expectation',{expectedStatus:200});
    assert.equal(expected.status,200);
    await assert.rejects(service.request(route+'?fixture=private-query',{invalidReply:'private body at /fixture/private'},'fresh-register-source',{expectedStatus:200}),
      {message:'native-harness-failed',code:'native-harness-failed'});
    const prefix='WINDOWS_MIGRATION_TRACE ';
    assert.equal(logs.length,1);
    assert.ok(logs[0].startsWith(prefix));
    assert.deepEqual(JSON.parse(logs[0].slice(prefix.length)),{
      trace:'harness-failure',request:'fresh-register-source',checkpoint:'response-json',status:200,harnessCode:'native-harness-failed',
    });
  }finally{await service.stop();}
});

test('native harness failures expose fixed codes, never exception messages or paths',()=>{
  for(const code of ['native-service-exited','native-observer-timeout'] as const)assert.equal(nativeHarnessCode(new NativeHarnessError(code)),code);
  assert.equal(nativeHarnessCode(new assert.AssertionError({message:'private fixture /fixture/secret'})),'native-assertion-failed');
  assert.equal(nativeHarnessCode(Object.assign(new Error('/fixture/private'),{name:'TimeoutError'})),'native-request-timeout');
  assert.equal(nativeHarnessCode(Object.assign(new Error('/fixture/private'),{code:'ENOENT'})),'native-harness-failed');
});

test('native trace keeps the fixed transport code when the socket closes before an HTTP response',{timeout:15000},async t=>{
  const logs:string[]=[];
  t.mock.method(console,'log',(line:string)=>logs.push(line));
  const service=await nativeService({},()=>{},'tests/fixtures/windows-observer-probe.mjs');
  try{
    const route='/v1/setup/managed-step';
    await service.request(route,{expectation:true},'fresh-expectation',{expectedStatus:200});
    await assert.rejects(service.request(route+'?fixture=private-query',{disconnect:true},'fresh-register-source',{expectedStatus:200}),
      {message:'native-harness-failed',code:'native-harness-failed'});
    const prefix='WINDOWS_MIGRATION_TRACE ';
    assert.equal(logs.length,1);
    assert.ok(logs[0].startsWith(prefix));
    const trace=JSON.parse(logs[0].slice(prefix.length));
    const {requestErrorCode,...fields}=trace;
    assert.ok(['UND_ERR_SOCKET','ECONNRESET'].includes(requestErrorCode),'expected a fixed socket failure code');
    assert.deepEqual(fields,{trace:'harness-failure',request:'fresh-register-source',checkpoint:'http',harnessCode:'native-harness-failed'});
  }finally{await service.stop();}
});

test('native trace omits errors with unrecognized codes even when their message names a known code',{timeout:15000},async t=>{
  const logs:string[]=[];
  t.mock.method(console,'log',(line:string)=>logs.push(line));
  const service=await nativeService({},()=>{},'tests/fixtures/windows-observer-probe.mjs');
  try{
    const cause=Object.assign(new Error('ECONNRESET at /fixture/private'),{code:'ECONNRESET-private'});
    t.mock.method(globalThis,'fetch',async()=>{throw Object.assign(new TypeError('private fetch failure',{cause}),{code:'private-code'});});
    await assert.rejects(service.request('/v1/setup',undefined,'fresh-complete-status',{expectedStatus:200}),
      {message:'native-harness-failed',code:'native-harness-failed'});
    assert.deepEqual(logs,['WINDOWS_MIGRATION_TRACE '+JSON.stringify({
      trace:'harness-failure',request:'fresh-complete-status',checkpoint:'http',harnessCode:'native-harness-failed',
    })]);
  }finally{await service.stop();}
});
