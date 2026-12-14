import assert from 'node:assert/strict';
import fs from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { test } from 'node:test';
import { readActivityEvents, readSettledActivityEvents } from '../fixtures/subagent-activity-events.ts';

test('a live observer read waits for the final newline without losing completed receipts', t => {
  const root = fs.mkdtempSync(path.join(tmpdir(), 'activity-events-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const file = path.join(root, 'events.jsonl');
  assert.deepEqual(readActivityEvents(root), []);
  const missing = { pass: true };
  assert.deepEqual(readSettledActivityEvents(root, missing), []);
  assert.deepEqual(missing, { pass: true });
  const reply = { type: 'report-reply', error: 'invalid' };
  const terminal = { type: 'native-shape', kind: 'session.execution.succeeded' };
  const row = JSON.stringify(terminal);
  fs.writeFileSync(file, `${JSON.stringify(reply)}\n${row.slice(0, -1)}`);
  assert.deepEqual(readActivityEvents(root), [reply]);
  assert.throws(() => readActivityEvents(root, true), SyntaxError);
  const unterminated = { pass: true };
  assert.deepEqual(readSettledActivityEvents(root, unterminated), []);
  assert.deepEqual(unterminated, { pass: false, observerRecords: 'unterminated' });
  fs.appendFileSync(file, row.slice(-1));
  assert.deepEqual(readActivityEvents(root), [reply]);
  fs.appendFileSync(file, '\n');
  assert.deepEqual(readActivityEvents(root, true), [reply, terminal]);

  fs.appendFileSync(file, '{"type":\n');
  assert.throws(() => readActivityEvents(root), SyntaxError, 'a malformed complete line is not a partial append');
  assert.throws(() => readActivityEvents(root, true), SyntaxError);
  const malformed = { pass: true };
  assert.deepEqual(readSettledActivityEvents(root, malformed), []);
  assert.deepEqual(malformed, { pass: false, observerRecords: 'malformed' });
});
