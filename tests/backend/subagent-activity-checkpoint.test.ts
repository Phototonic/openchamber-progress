import assert from 'node:assert/strict';
import { test } from 'node:test';
import { classifyNativeFailure, nativeFailureCheckpoint, PollTimeoutError, type NativeRequestCheckpoint } from '../fixtures/subagent-activity-checkpoint.ts';

test('native failure classes allowlist SDK reasons without retaining the error payload', () => {
  const clientError = (reason: string, name = 'ClientError') => Object.assign(new Error('private payload', { cause: { detail: 'private cause' } }), {
    name, reason,
  });
  assert.deepEqual(classifyNativeFailure(clientError('UnexpectedStatus'), 'prompt-sent'), {
    name: 'ClientError', category: 'prompt-rejected', reason: 'UnexpectedStatus',
  });
  assert.equal(classifyNativeFailure(clientError('UnexpectedStatus'), 'waiting-for-terminal').category, 'unexpected-status');
  // An interrupt after an accepted prompt has no active prompt step.
  assert.equal(classifyNativeFailure(clientError('UnexpectedStatus')).category, 'unexpected-status');
  assert.equal(classifyNativeFailure(clientError('Transport'), 'waiting-for-terminal').category, 'transport-error');
  assert.equal(classifyNativeFailure(clientError('Transport'), 'waiting-for-terminal', true).category, 'wait-timeout');
  const unavailable = Object.assign(new Error('private message'), {
    name: 'ServiceUnavailableError', _tag: 'ServiceUnavailableError', data: { message: 'private server detail' },
  });
  assert.deepEqual(classifyNativeFailure(unavailable, 'waiting-for-terminal'), {
    name: 'ServiceUnavailableError', category: 'server-rejected',
  });
  const locationMissing = Object.assign(new Error('private location'), { name: 'LocationNotFoundError' });
  assert.deepEqual(classifyNativeFailure(locationMissing, 'prompt-sent'), {
    name: 'LocationNotFoundError', category: 'prompt-rejected',
  });
  assert.deepEqual(classifyNativeFailure(new PollTimeoutError('private poll label')), {
    name: 'PollTimeoutError', category: 'poll-timeout',
  });
  assert.deepEqual(classifyNativeFailure(clientError('private reason')), {
    name: 'ClientError', category: 'unknown',
  });
  assert.deepEqual(classifyNativeFailure(clientError('Transport', 'private name')), {
    name: 'unknown', category: 'unknown',
  });
});

test('a reply and an incomplete terminal wait are separate facts on the same numbered request', () => {
  const observation = {
    request: 40, requestInStage: 2, step: 'waiting-for-terminal', stepCompleted: false, sentAt: 1000,
    elapsedMs: { 'prompt-sent': 5, 'waiting-for-terminal': 120 },
    sessionID: 'private session',
  } satisfies NativeRequestCheckpoint & { sessionID: string };
  assert.deepEqual(nativeFailureCheckpoint(observation, 1020), {
    request: 40, requestInStage: 2, step: 'waiting-for-terminal', stepCompleted: false,
    elapsedMs: { 'prompt-sent': 5, 'reply-received': 20, 'waiting-for-terminal': 120 },
  });
  assert.ok(!('reply-received' in nativeFailureCheckpoint(observation).elapsedMs));
  assert.ok(!('reply-received' in nativeFailureCheckpoint(observation, 999).elapsedMs));
});
