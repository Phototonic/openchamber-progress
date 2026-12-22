import {test} from 'node:test';
import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {MINIMUM_HOST,PLUGIN_VERSION,SDK_VERSION,installedVersion} from '../../scripts/supported-versions.ts';

const newerOrSame=(a:string,b:string)=>{
  const [x,y]=[a,b].map(v=>v.split('.').map(Number));
  for(let i=0;i<3;i++)if(x[i]!==y[i])return x[i]!>y[i]!;
  return true;
};

test('installed packages are exactly the declared build versions',()=>{
  assert.equal(installedVersion('@openchamber/sdk'),SDK_VERSION);
  assert.equal(installedVersion('@opencode/plugin'),PLUGIN_VERSION);
  // The companion bundles schemas from the plugin's own release.
  assert.equal(installedVersion('@opencode/schema'),PLUGIN_VERSION);
});

test('the build SDK is never older than the oldest supported host',()=>{
  assert.ok(newerOrSame(SDK_VERSION,MINIMUM_HOST),`${SDK_VERSION} is older than ${MINIMUM_HOST}`);
  assert.ok(newerOrSame('2.10.0','2.9.9')&&!newerOrSame('2.8.2','2.8.3'),'versions compare by number');
});

test('third-party notices name the versions that are bundled',()=>{
  const notices=readFileSync(new URL('../../THIRD_PARTY_NOTICES.md',import.meta.url),'utf8');
  for(const [name,version] of [['@openchamber/sdk',SDK_VERSION],['@opencode/plugin',PLUGIN_VERSION],['@opencode/schema',PLUGIN_VERSION],
    ['zod',installedVersion('zod')],['effect',installedVersion('effect')],['markdown-it',installedVersion('markdown-it')]])
    assert.ok(notices.includes(`| ${name} | ${version} |`),`${name} ${version} is missing from the notices table`);
});
