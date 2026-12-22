/** package.json is the only place these versions are written; checks and fixtures read them here.
 * The SDK this package is built against and the oldest host it supports move independently. */
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const manifest=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'));
const exact=(value:unknown,name:string):string=>{
  assert.ok(typeof value==='string'&&/^\d+\.\d+\.\d+$/.test(value),`exact ${name} version required`);
  return value;
};

/** The manifest's host range, as the host reads it. */
export const HOST_RANGE:string=manifest.openchamber.engines.openchamber;
assert.ok(HOST_RANGE.startsWith('>='),'the host range is a single lower bound');
/** Oldest supported OpenChamber: host acceptance runs against exactly this version. */
export const MINIMUM_HOST=exact(HOST_RANGE.slice(2),'minimum host');
/** The @openchamber/sdk the guests and service are built with. */
export const SDK_VERSION=exact(manifest.dependencies['@openchamber/sdk'],'@openchamber/sdk');
/** The @opencode/plugin the companion is built with. */
export const PLUGIN_VERSION=exact(manifest.dependencies['@opencode/plugin'],'@opencode/plugin');

export const installedVersion=(name:string):string=>
  JSON.parse(readFileSync(new URL(`../node_modules/${name}/package.json`,import.meta.url),'utf8')).version;
