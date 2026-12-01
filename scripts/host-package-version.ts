import assert from 'node:assert/strict';
import {existsSync,readFileSync,realpathSync,statSync} from 'node:fs';
import path from 'node:path';

/** Version of the package owning the supplied module, never the candidate's engine floor. */
export function hostPackageVersion(moduleFile:string):string {
  const file=realpathSync(moduleFile);
  assert.ok(statSync(file).isFile(),'host module file required');
  for(let dir=path.dirname(file);;dir=path.dirname(dir)){
    // Node package scopes do not extend through a node_modules boundary.
    if(path.basename(dir)==='node_modules')break;
    const manifestFile=path.join(dir,'package.json');
    if(existsSync(manifestFile)){
      const manifest=JSON.parse(readFileSync(manifestFile,'utf8'));
      assert.equal(manifest.name,'@openchamber/web','host module must belong to an isolated web host package');
      assert.ok(typeof manifest.version==='string'&&/^\d+\.\d+\.\d+$/.test(manifest.version),'host package version required');
      return manifest.version;
    }
    if(dir===path.dirname(dir))break;
  }
  assert.fail('host module must belong to an isolated web host package');
}
