import assert from 'node:assert/strict';
import { once } from 'node:events';
import { createConnection } from 'node:net';
import { test } from 'node:test';
import { MENTIONS_SEARCH_PATH, SESSION_EVENTS_PATH } from '@openchamber/sdk';
import { createProgressServer } from '../../service/server.ts';
import { LIMITS } from '../../shared/progress.ts';

const auth = 'Authorization: Bearer fixture-only\r\n';

async function pipeline(target: string, body: Buffer, authorization = auth) {
  // No persistent store is needed; an authenticated health read returns 503,
  // which is enough to distinguish a follow-up response from a stalled socket.
  const server = createProgressServer(undefined, 'fixture-only');
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const socket = createConnection((server.address() as { port: number }).port, '127.0.0.1');
  let wire = '';
  try {
    socket.setEncoding('ascii');
    socket.on('data', chunk => { wire += chunk; });
    const closed = once(socket, 'end', { signal: AbortSignal.timeout(3000) });
    const head = `POST ${target} HTTP/1.1\r\nHost: localhost\r\n${authorization}Content-Length: ${body.length}\r\n\r\n`;
    const followup = `GET /health HTTP/1.1\r\nHost: localhost\r\n${auth}Connection: close\r\n\r\n`;
    socket.write(Buffer.concat([Buffer.from(head), body, Buffer.from(followup)]));
    await closed.catch(error => {
      if (error.name === 'AbortError') {
        assert.fail(`Pipeline stalled after ${wire.match(/^HTTP\/1\.1 \d+/)?.[0] ?? 'no response'}`);
      }
      throw error;
    });
    return wire;
  } finally {
    socket.destroy();
    server.closeAllConnections();
    await new Promise<void>(resolve => server.close(() => resolve()));
  }
}

function assertRejection(wire: string, status: number, error: string, requireClose = false) {
  assert.match(wire, new RegExp(`^HTTP/1\\.1 ${status} `));
  assert.ok(wire.includes(JSON.stringify({ error })), `Missing ${error} response body`);
  if (requireClose || !/\r\nHTTP\/1\.1 503 /.test(wire)) {
    assert.match(wire.split('\r\n\r\n', 1)[0], /^connection: close\r?$/im);
  }
}

for (const path of [SESSION_EVENTS_PATH, MENTIONS_SEARCH_PATH]) {
  test(`oversized POST to ${path} returns 413 without stalling the pipeline`, async () => {
    // A body large enough to span multiple reads exercises the early return
    // while bytes are still pending, not just a size check after receiving EOF.
    const wire = await pipeline(path, Buffer.alloc(1024 * 1024 + 1, 'x'));
    assertRejection(wire, 413, 'request-too-large');
  });
}

test('auth and origin refusals with unread bodies do not stall the pipeline', async () => {
  const body = Buffer.alloc(LIMITS.requestBytes + 1, 'x');
  assertRejection(await pipeline(SESSION_EVENTS_PATH, body, ''), 401, 'unauthorized', true);
  assertRejection(await pipeline(`http://example.invalid${SESSION_EVENTS_PATH}`, body), 404, 'not-found', true);
});

test('invalid JSON after consuming the body leaves the pipeline usable', async () => {
  const wire = await pipeline(SESSION_EVENTS_PATH, Buffer.from('{'));
  assert.match(wire, /^HTTP\/1\.1 400 /);
  assert.match(wire, /\r\nHTTP\/1\.1 503 /);
});
