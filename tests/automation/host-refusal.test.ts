import { test } from 'node:test';
import assert from 'node:assert/strict';
import { assertRefusal } from '../../scripts/host-refusal.ts';
import { MINIMUM_HOST } from '../../scripts/supported-versions.ts';

// Recorded from the real installers of 2.8.2 and 2.9.0.
const permissions = { ok: false, code: 'invalid-manifest', reason: 'contributes.capabilities may list "prompt", "sessions", "files", "model", "shells", "microphone".' };
const version = { ok: false, code: 'host-too-old', required: MINIMUM_HOST };

test('each older host is held to its own refusal', () => {
  assertRefusal(permissions, '2.8.2');
  for (const host of ['2.9.0', '2.9.1', '2.10.0', '2.10.1']) assertRefusal(version, host);
});

test('no other refusal is accepted', () => {
  for (const [host, result] of [
    ['2.8.2', { ok: true }], ['2.8.2', version], ['2.8.2', { ok: false, code: 'invalid-manifest' }],
    ['2.8.2', { ...permissions, reason: 'contributes.panel.entry is missing.' }],
    ['2.9.0', { ok: true }], ['2.9.0', permissions], ['2.9.0', { ...version, required: '2.9.1' }],
  ] as const) assert.throws(() => assertRefusal(result, host), /known reason/, `${host} ${JSON.stringify(result)}`);
});

test('a supported host and a host without a recorded refusal are errors, not passes', () => {
  assert.throws(() => assertRefusal(version, MINIMUM_HOST), /must not refuse/);
  assert.throws(() => assertRefusal(permissions, '2.7.1'), /no recorded refusal/);
});
