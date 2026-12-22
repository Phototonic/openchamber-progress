/** The refusal an OpenChamber below the supported floor gives this package. */
import assert from 'node:assert/strict';
import { MINIMUM_HOST } from './supported-versions.ts';

export type Refusal = { code: 'invalid-manifest'; reason: string } | { code: 'host-too-old'; required: string };

const parts = (version: string) => version.split('.').map(Number) as [number, number, number];
const below = (a: string, b: string) => { const x = parts(a), y = parts(b); const at = x.findIndex((n, i) => n !== y[i]); return at >= 0 && x[at]! < y[at]!; };

/** From 2.9.0 a host reads the version range first and names the version it needs. 2.8.2 reads the requested
 * permissions first, so it answers with the list of those it knows and never mentions a version. */
export function expectedRefusal(hostVersion: string): Refusal {
  assert.ok(below(hostVersion, MINIMUM_HOST), `OpenChamber ${hostVersion} is supported and must not refuse this package`);
  if (hostVersion === '2.8.2') return { code: 'invalid-manifest', reason: 'contributes.capabilities may list "prompt", "sessions", "files", "model", "shells", "microphone".' };
  assert.ok(!below(hostVersion, '2.9.0'), `no recorded refusal for OpenChamber ${hostVersion}; record it before checking`);
  return { code: 'host-too-old', required: MINIMUM_HOST };
}

/** Accepts only the refusal this host version gives: another reason means the package is broken in another way. */
export function assertRefusal(result: unknown, hostVersion: string): Refusal {
  const expected = expectedRefusal(hostVersion);
  assert.deepEqual(result, { ok: false, ...expected }, `OpenChamber ${hostVersion} must refuse this package for its known reason`);
  return expected;
}
