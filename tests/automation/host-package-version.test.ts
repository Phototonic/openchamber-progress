import {test} from 'node:test';
import assert from 'node:assert/strict';
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import {hostPackageVersion} from '../../scripts/host-package-version.ts';

test('host version follows both published module layouts, not the candidate floor',()=>{
  const root=mkdtempSync(join(tmpdir(),'host-version-'));
  try {
    for(const [layout,version] of [['server','2.7.1'],['build/server','2.8.2']]){
      const server=join(root,layout);
      mkdirSync(join(server,'lib/guests'),{recursive:true});
      writeFileSync(join(root,'package.json'),JSON.stringify({name:'@openchamber/web',version}));
      for(const module of [join(server,'index.js'),join(server,'lib/guests/install.js')]){
        writeFileSync(module,'');
        assert.equal(hostPackageVersion(module),version);
      }
    }
  }finally{rmSync(root,{recursive:true,force:true});}
});

test('host version rejects an unrelated owner rather than borrowing an ancestor host version',()=>{
  const root=mkdtempSync(join(tmpdir(),'host-version-'));
  try {
    const module=join(root,'build/server/index.js');
    mkdirSync(join(root,'build/server'),{recursive:true});
    writeFileSync(module,'');
    writeFileSync(join(root,'package.json'),JSON.stringify({name:'@openchamber/web',version:'2.8.2'}));
    const owner=join(root,'build/package.json');
    writeFileSync(owner,JSON.stringify({name:'unrelated',version:'2.8.2'}));
    assert.throws(()=>hostPackageVersion(module),/isolated web host package/);
    writeFileSync(owner,JSON.stringify({name:'@openchamber/web',version:'unknown'}));
    assert.throws(()=>hostPackageVersion(module),/host package version required/);
    const orphan=join(root,'node_modules/orphan/index.js');
    mkdirSync(join(root,'node_modules/orphan'),{recursive:true});
    writeFileSync(orphan,'');
    assert.throws(()=>hostPackageVersion(orphan),/isolated web host package/);
  }finally{rmSync(root,{recursive:true,force:true});}
});
