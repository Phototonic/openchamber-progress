import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync } from 'node:fs';
import { OPENSPEC_EXEC, verifyOpenSpecGoLive } from '../../scripts/verify-package.ts';
import { parseManifestJson } from '@openchamber/sdk/schemas';

const candidate=JSON.parse(readFileSync('package.json','utf8'));
const presentation={match:'agent_progress_report',name:'Agent progress report',icon:'list-check-2',output:'text'};

test('candidate SDK parser retains exact neutral report identity and literal text, without outcome templates',()=>{
  const parsed=parseManifestJson(JSON.stringify(candidate));
  assert.equal(parsed.ok,true);
  if(!parsed.ok)throw new Error('candidate manifest rejected');
  assert.deepEqual(candidate.openchamber.contributes.tools,[presentation]);
  assert.deepEqual(parsed.manifest.contributes.tools,[presentation]);
  assert.deepEqual(parsed.manifest.contributes.panel,{id:'agent-progress-probe',name:'Agent progress',icon:'checkbox-circle',entry:'ui/panel/index.html',mobile:true});
  assert.deepEqual(parsed.manifest.contributes.page,{entry:'ui/page/index.html',title:'Agent progress',mobile:true});
  assert.equal(parsed.manifest.engines?.openchamber,'>=2.8.2');
  assert.equal(candidate.dependencies['@openchamber/sdk'],'2.8.2');
  assert.equal(candidate.dependencies['@opencode/plugin'],'2.1.4');
  const without=structuredClone(candidate);delete without.openchamber.contributes.tools;
  const baseline=parseManifestJson(JSON.stringify(without));assert.equal(baseline.ok,true);
  if(!baseline.ok)throw new Error('baseline manifest rejected');
  const {tools,...contributions}=parsed.manifest.contributes;
  assert.deepEqual(contributions,baseline.manifest.contributes,'presentation adds no grants or changes to runtime contributions');
  assert.equal(parsed.manifest.contributes.opencodePlugin,'build/companion');
  assert.deepEqual(candidate.openchamber.contributes.capabilities,['sessions']);
  // The one declared scope: the OpenSpec command, the Node runtime it may run through, and the Windows tool that ends it. Nothing else, in this order.
  assert.deepEqual(candidate.openchamber.contributes.service,{entry:'build/service/main.js',runtime:'host',permissions:{exec:['openspec','node','taskkill']}});
});

test('distribution projection preserves the complete presentation through the actual SDK parser',()=>{
  // package.ts copies this block as-is; the separate folder/ZIP gate checks its artifacts.
  const {name,version,license,openchamber}=candidate;
  const parsed=parseManifestJson(JSON.stringify({name,version,license,type:'module',openchamber}));
  assert.equal(parsed.ok,true);
  if(!parsed.ok)throw new Error('distribution manifest rejected');
  assert.equal(parsed.manifest.engines?.openchamber,'>=2.8.2');
  assert.equal(parsed.manifest.contributes.opencodePlugin,'build/companion');
  assert.deepEqual(parsed.manifest.contributes.tools,[presentation]);
  assert.deepEqual(parsed.manifest.contributes.panel,{id:'agent-progress-probe',name:'Agent progress',icon:'checkbox-circle',entry:'ui/panel/index.html',mobile:true});
  assert.deepEqual(parsed.manifest.contributes.page,{entry:'ui/page/index.html',title:'Agent progress',mobile:true});
});

test('installed SDK retains shipped mobile opt-ins and supports independent literal-true opt-ins',()=>{
  const sdk=JSON.parse(readFileSync('node_modules/@openchamber/sdk/package.json','utf8'));
  assert.equal(sdk.version,'2.8.2');
  assert.equal(candidate.openchamber.contributes.panel.mobile,true);
  assert.equal(candidate.openchamber.contributes.page.mobile,true);
  for(const surface of ['panel','page']) {
    const enabled=structuredClone(candidate);enabled.openchamber.contributes[surface].mobile=true;
    const other=surface==='panel'?'page':'panel';
    delete enabled.openchamber.contributes[other].mobile;
    const parsed=parseManifestJson(JSON.stringify(enabled));assert.equal(parsed.ok,true);
    if(!parsed.ok)throw new Error('mobile fixture rejected');
    assert.equal((parsed.manifest.contributes[surface as 'panel'|'page'] as {mobile?:true}).mobile,true);
    assert.equal('mobile' in (parsed.manifest.contributes[other] as object),false);
    for(const invalid of [false,'true',1]) {
      enabled.openchamber.contributes[surface].mobile=invalid;
      assert.equal(parseManifestJson(JSON.stringify(enabled)).ok,false);
    }
  }
});

// --- the declaration and the interface entry go live together ---------------------------------------------------------------

const ON='/* rail */ const marker = "agent-progress-openspec-entry=on";',OFF='/* rail */ const marker = "agent-progress-openspec-entry=off";';
const declare=(exec?:unknown,extra:Record<string,unknown>={})=>{const m=structuredClone(candidate);m.openchamber.contributes.service.permissions=exec===undefined?{...extra}:{exec,...extra};return m;};
// A service bundle with and without the command runner: its literals exist nowhere else in the service.
const WIRED='const switches = {OPENSPEC_NO_UPDATE_CHECK: "1"}; const tool = "taskkill.exe";',UNWIRED='console.log("service");';
const live=(manifest:unknown,panel:string,page:string,service=WIRED)=>verifyOpenSpecGoLive(manifest,{panel,page,service});

test('the host parser keeps the declared executables exactly, in the declared order, and nothing else in the service scope',()=>{
  const parsed=parseManifestJson(JSON.stringify(candidate));
  assert.equal(parsed.ok,true);
  if(!parsed.ok)throw new Error('candidate manifest rejected');
  assert.deepEqual(parsed.manifest.contributes.service?.permissions,{exec:['openspec','node','taskkill']});
  assert.deepEqual([...OPENSPEC_EXEC],['openspec','node','taskkill']);
});

test('the packaging check accepts a declaration with the entry, and no declaration without it',()=>{
  assert.deepEqual(live(candidate,ON,ON),{declared:true,entry:true,wired:true});
  assert.deepEqual(live(declare(),OFF,OFF,UNWIRED),{declared:false,entry:false,wired:false});
  assert.deepEqual(live(declare([]),OFF,OFF,UNWIRED),{declared:false,entry:false,wired:false},'an empty list declares nothing');
});

test('the packaging check fails when the executables are declared but a bundle lacks the entry',()=>{
  assert.throws(()=>live(candidate,OFF,OFF),/declares the OpenSpec executables but the rail and board bundles lack the entry/);
  assert.throws(()=>live(candidate,ON,OFF),/disagree/);
  assert.throws(()=>live(candidate,OFF,ON),/disagree/);
});

test('the packaging check fails when a bundle carries the entry but the executables are not declared',()=>{
  assert.throws(()=>live(declare(),ON,ON,UNWIRED),/carry the OpenSpec entry but the manifest does not declare/);
  assert.throws(()=>live(declare([]),ON,ON,UNWIRED),/carry the OpenSpec entry but the manifest does not declare/);
  const without=structuredClone(candidate);delete without.openchamber.contributes.service.permissions;
  assert.throws(()=>live(without,ON,ON,UNWIRED),/does not declare/);
  assert.throws(()=>live({},ON,ON,UNWIRED),/does not declare/);
});

test('the packaging check ties the service bundle to the declaration: a wired service without it, and a declaration without a wired service, both fail',()=>{
  // The doctored case of the review: nothing declared, the entry built in, and a service that would start the command.
  assert.throws(()=>live(declare(),ON,ON,WIRED),/service bundle runs the OpenSpec command but the manifest does not declare/);
  assert.throws(()=>live(declare(),OFF,OFF,WIRED),/service bundle runs the OpenSpec command but the manifest does not declare/);
  assert.throws(()=>live(candidate,ON,ON,UNWIRED),/manifest declares the OpenSpec executables but the service bundle does not run the command/);
  // Either literal alone is a service that is neither wired nor unwired.
  assert.throws(()=>live(candidate,ON,ON,'const tool = "taskkill.exe";'),/holds only part of the command runner/);
  assert.throws(()=>live(candidate,ON,ON,'const x = "OPENSPEC_NO_UPDATE_CHECK";'),/holds only part of the command runner/);
});

test('nothing but executables may be declared, declared or not',()=>{
  assert.throws(()=>live(declare(['openspec','node','taskkill'],{sockets:[]}),ON,ON),/nothing but executables/);
  assert.throws(()=>live(declare(undefined,{sockets:[{id:'x'}]}),OFF,OFF,UNWIRED),/nothing but executables/);
  assert.throws(()=>live(declare([],{sockets:[]}),OFF,OFF,UNWIRED),/nothing but executables/);
});

test('the packaging check fails on a bundle that says nothing or both, and on a declaration that is not exactly the list',()=>{
  assert.throws(()=>live(candidate,'const a = 1;',ON),/rail bundle must carry exactly one/);
  assert.throws(()=>live(candidate,ON,'const a = 1;'),/board bundle must carry exactly one/);
  assert.throws(()=>live(candidate,ON+OFF,ON),/rail bundle must carry exactly one/);
  for(const wrong of [['openspec'],['openspec','node'],['node','openspec','taskkill'],['openspec','node','taskkill','sh'],['openspec','node','taskkill','taskkill']])
    assert.throws(()=>live(declare(wrong),ON,ON),/exactly the command, node and taskkill/,JSON.stringify(wrong));
  assert.throws(()=>live(declare(['openspec','node','taskkill'],{sockets:[]}),ON,ON),/nothing but executables/);
});

test('the built rail, board and service bundles and the committed manifest agree',{skip:!['ui/panel/main.js','ui/page/main.js','build/service/main.js'].every(file=>existsSync(file))?'bundles are not built':false},()=>{
  assert.deepEqual(live(candidate,readFileSync('ui/panel/main.js','utf8'),readFileSync('ui/page/main.js','utf8'),readFileSync('build/service/main.js','utf8')),{declared:true,entry:true,wired:true});
});
