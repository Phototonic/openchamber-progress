import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import {spawn} from 'node:child_process';
import {once} from 'node:events';
import {isolatedEnvironment} from '../fixtures/managed.ts';
import {fixedRequestErrorCode,nativeService,NativeHarnessError,nativeHarnessCode,type Observation} from '../fixtures/windows-service-driver.ts';
import {reducedEvidence,reducedFrames} from '../fixtures/windows-exit-evidence.ts';
import {startedProcesses} from '../fixtures/windows-started-processes.ts';

function assertTiming(...timings:unknown[]){
  for(const ms of timings)assert.ok(typeof ms==='number'&&Number.isSafeInteger(ms)&&ms>=0,'expected a non-negative millisecond count');
}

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
    assert.equal(logs.length,0,'successful requests do not emit a transport trace');
    await assert.rejects(service.request(route+'?fixture=private-query',{invalidReply:'private body at /fixture/private'},'fresh-register-source',{expectedStatus:200}),
      {message:'native-harness-failed',code:'native-harness-failed'});
    const prefix='WINDOWS_MIGRATION_TRACE ';
    assert.equal(logs.length,1);
    assert.ok(logs[0].startsWith(prefix));
    const {elapsedMs,idleMs,transport,...fields}=JSON.parse(logs[0].slice(prefix.length));
    assertTiming(elapsedMs,idleMs);
    assert.deepEqual(fields,{
      trace:'harness-failure',request:'fresh-register-source',checkpoint:'response-json',status:200,harnessCode:'native-harness-failed',
      childExited:false,
    });
    assert.ok(transport.sendCount>=1);
    assert.ok(Number.isSafeInteger(transport.client.socketId));
    const {requestStarted,bodyComplete,bodyEndMs,responseFinishMs}=transport.server.current;
    assert.equal(requestStarted,true);
    assert.equal(bodyComplete,true);
    assertTiming(bodyEndMs,responseFinishMs);
    assert.ok(transport.server.newestSocket.socketId>=transport.server.current.socket.socketId);
    assert.ok(Number.isSafeInteger(transport.server.newestSocket.requestCount));
    assert.doesNotMatch(logs[0],/private|127\.0\.0\.1/);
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
    for(let i=0;i<4;i++)await service.request(route,{expectation:true},'fresh-expectation',{expectedStatus:200});
    await assert.rejects(service.request(route+'?fixture=private-query',{disconnect:true},'fresh-register-source',{expectedStatus:200}),
      {message:'native-harness-failed',code:'native-harness-failed'});
    const prefix='WINDOWS_MIGRATION_TRACE ';
    assert.equal(logs.length,1);
    assert.ok(logs[0].startsWith(prefix));
    const {requestErrorCode,elapsedMs,idleMs,transport,...fields}=JSON.parse(logs[0].slice(prefix.length));
    assertTiming(elapsedMs,idleMs);
    assert.ok(['UND_ERR_SOCKET','ECONNRESET'].includes(requestErrorCode),'expected a fixed socket failure code');
    assert.deepEqual(fields,{trace:'harness-failure',request:'fresh-register-source',checkpoint:'http',harnessCode:'native-harness-failed',childExited:false});
    const {client,server}=transport;
    assert.equal(typeof client.reused,'boolean');
    assertTiming(server.current.bodyEndMs);
    // Pool selection is not contractual; verify what the trace reports for
    // whichever connection fetch used, without forcing a different transport.
    if(client.reused){
      assert.equal(client.previous.service,transport.service);
      assertTiming(client.socketIdleMs);
      assert.equal(server.current.socket.socketId,server.previous.socket.socketId,'both sides must agree on reuse');
    }else{
      assert.equal(client.previous,undefined);
      assert.equal(client.socketIdleMs,undefined);
      assert.equal(server.previous,null);
    }
    assert.equal(server.current.requestStarted,true);
    assert.equal(server.current.bodyComplete,true);
    assert.equal(server.current.responseFinishMs,undefined);
    // Snapshot may overtake the OS close event; do not mistake missing evidence
    // for proof the socket is still open.
    assert.ok(['not-observed','close-without-peer-end'].includes(server.current.socket.termination));
    assert.doesNotMatch(logs[0],/private|127\.0\.0\.1/);
  }finally{await service.stop();}
});

test('request error classifier reads only a string code on the error or its immediate Error cause',()=>{
  const refused=Object.assign(new AggregateError([]),{code:'ECONNREFUSED'});
  assert.equal(fixedRequestErrorCode(refused),'ECONNREFUSED');
  assert.equal(fixedRequestErrorCode(new TypeError('private fetch failure',{cause:refused})),'ECONNREFUSED');
  const unknown=Object.assign(new Error('ECONNRESET at /fixture/private'),{code:'ECONNRESET-private'});
  assert.equal(fixedRequestErrorCode(new TypeError('private fetch failure',{cause:unknown})),'unrecognized-code');
  assert.equal(fixedRequestErrorCode(new Error('wrapper',{cause:{code:'ECONNRESET'}})),undefined);
  assert.equal(fixedRequestErrorCode(new Error('wrapper',{cause:new Error('nested',{cause:refused})})),undefined);
  assert.equal(fixedRequestErrorCode(new DOMException('private abort reason','AbortError')),undefined);
});

test('native trace records how an ended service exited, with reduced frames and no message or path',{timeout:30000},async t=>{
  const win=process.platform==='win32',root=fs.mkdtempSync(win?`${path.parse(os.tmpdir()).root}native-exit-`:'/tmp/opencode/native-exit-'),logs:string[]=[],prefix='WINDOWS_MIGRATION_TRACE ';
  t.mock.method(console,'log',(line:string)=>logs.push(line));
  const fail=async(body:object)=>{
    const env=isolatedEnvironment(root),service=await nativeService(env,()=>{},'tests/fixtures/windows-observer-probe.mjs');
    try{await assert.rejects(service.request('/v1/setup/managed-step',body,'fresh-register-source',{expectedStatus:200}));}finally{await service.stop();}
    assert.deepEqual(fs.readdirSync(env.TMPDIR!),[],'the report folder is removed');
    assert.equal(logs.length,1);const line=logs.pop()!;
    assert.doesNotMatch(line,/private|127\.0\.0\.1|native-exit-|fixture-only/);
    return JSON.parse(line.slice(prefix.length));
  };
  try{
    const crashed=await fail({crash:'private message at /fixture/private'});
    assert.equal(crashed.transport.server.missing,'disconnected');
    const {frames,nativeFrames,...ended}=crashed.ended;
    assert.deepEqual(ended,{exited:true,exitCode:1,signal:null,stderr:'javascript',report:{trigger:'Exception',event:'other',thread:'main'},errorName:'TypeError',errorCode:'ERR_FIXTURE_CRASH'});
    assert.match(frames[0],/^\S+ tests\/fixtures\/windows-observer-probe\.mjs:\d+$/);
    assert.ok((nativeFrames??[]).every((name:string)=>/^[\w:~]+$/.test(name)));
    // A silent end leaves only the exit: no report and an empty stderr.
    assert.deepEqual((await fail({exit:7})).ended,{exited:true,exitCode:7,signal:null,stderr:'empty',report:null});
    // Ended from outside. On Windows that is exit code 1, still with no report and nothing on stderr.
    assert.deepEqual((await fail({killed:true})).ended,{exited:true,exitCode:win?1:null,signal:win?null:'SIGKILL',stderr:'empty',report:null});
  }finally{fs.rmSync(root,{recursive:true,force:true});}
});

test('a service that ends before it listens is traced once with its exit',{timeout:15000},async t=>{
  const logs:string[]=[];
  t.mock.method(console,'log',(line:string)=>logs.push(line));
  await assert.rejects(nativeService({},()=>{},'tests/fixtures/private-missing-entry.mjs'),{code:'native-service-exited'});
  assert.equal(logs.length,1);assert.doesNotMatch(logs[0],/private/);
  const {request,harnessCode,ended}=JSON.parse(logs[0].slice('WINDOWS_MIGRATION_TRACE '.length));
  assert.deepEqual({request,harnessCode,exitCode:ended.exitCode,errorCode:ended.errorCode},{request:'startup',harnessCode:'native-service-exited',exitCode:1,errorCode:'ERR_MODULE_NOT_FOUND'});
});

test('exit evidence keeps fixed fields and repository frames only',()=>{
  const root='D:\\a\\Sample\\sample';
  assert.deepEqual(reducedFrames(['Error: private /fixture/private',
    '    at Socket.<anonymous> (file:///D:/a/sample/sample/build/service/main.js:120:7)',
    '    at async run (D:\\a\\sample\\sample\\shared\\store.ts:4:2)',
    '    at privateName (C:\\Users\\private\\x.js:1:1)','    at node:internal/main/worker_thread:9:1'],root),
  ['Socket.<anonymous> build/service/main.js:120','run shared/store.ts:4','external','? node:internal/main/worker_thread:9']);
  const ended={exited:true,exitCode:134,signal:null};
  assert.deepEqual(reducedEvidence(ended,'FATAL ERROR: private\n----- Native stack trace -----\n',{
    header:{trigger:'FatalError',event:'Allocation failed - JavaScript heap out of memory',threadId:3,cwd:'/fixture/private',commandLine:['private']},
    environmentVariables:{TOKEN:'private'},javascriptStack:{message:'No stack.',stack:['Unavailable.']},
    nativeStack:[{pc:'0x1',symbol:'node::OnFatalError(char const*, char const*) [/fixture/private/node]'},{pc:'0x2',symbol:' [/fixture/private/node]'}],
  },root),{...ended,stderr:'native',report:{trigger:'FatalError',event:'out-of-memory',thread:'worker'},nativeFrames:['node::OnFatalError','unknown']});
  // Unexpected shapes never throw and never pass text through.
  assert.deepEqual(reducedEvidence(ended,'private text',{header:{trigger:'private',event:null},javascriptStack:null,nativeStack:'private'}),
    {...ended,stderr:'other',report:{trigger:'other',event:'other',thread:'unknown'}});
});

test('ending started processes never touches a process that took over an exited one\'s id',{timeout:15000},async()=>{
  const script=['-e','setInterval(()=>{},1000)'],bystander=spawn(process.execPath,script,{stdio:'ignore'}),running=spawn(process.execPath,script,{stdio:'ignore'}),exited=spawn(process.execPath,['-e',''],{stdio:'ignore'});
  try{
    const processes=startedProcesses();processes.add(running);processes.add(exited);
    await once(exited,'exit');
    // What Windows does soon after an exit: the same id now names another process.
    Object.defineProperty(exited,'pid',{value:bystander.pid});
    const ended=once(running,'exit');processes.endAll();await ended;
    assert.equal(processes.reusedIds(),1);
    await new Promise(resolve=>setTimeout(resolve,200));
    assert.deepEqual([bystander.exitCode,bystander.signalCode],[null,null],'the other process keeps running');
  }finally{bystander.kill('SIGKILL');running.kill('SIGKILL');}
});
