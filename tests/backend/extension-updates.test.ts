import { test } from 'node:test';
import assert from 'node:assert/strict';
import http from 'node:http';
import https from 'node:https';
import { once } from 'node:events';
import { createProgressServer } from '../../service/server.ts';
import { SetupController } from '../../service/setup-controller.ts';

test('the former update GET uses normal auth and not-found responses without admitting the store or calling out', { timeout: 10000 }, async t => {
  // The saved client issues only the fixture's inbound loopback requests.
  const nativeRequest = http.request.bind(http);
  let outbound = 0;
  const blocked = () => { outbound++; throw Error('Outbound transport forbidden'); };
  t.mock.method(globalThis, 'fetch', blocked);
  t.mock.method(http, 'request', blocked);
  t.mock.method(http, 'get', blocked);
  t.mock.method(https, 'request', blocked);
  t.mock.method(https, 'get', blocked);

  const setup = new SetupController({ env: {} }, () => { throw Error('Fixture must not load the payload'); });
  const admit = t.mock.method(setup, 'currentForRequest', async () => { throw Error('Unknown route must not admit the store'); });
  const server = createProgressServer(undefined, 'fixture-only', undefined, setup);
  server.listen(0, '127.0.0.1'); await once(server, 'listening');
  const port = (server.address() as { port: number }).port;
  const request = (authorization?: string) => new Promise<{ status: number | undefined; cacheControl: string | undefined; body: unknown }>((resolve, reject) => {
    const req = nativeRequest({ host: '127.0.0.1', port, path: '/v1/extension-update', headers: authorization ? { authorization } : {} }, async res => {
      try {
        let text = '';
        res.setEncoding('utf8');
        for await (const chunk of res) text += chunk;
        resolve({ status: res.statusCode, cacheControl: res.headers['cache-control'], body: JSON.parse(text) });
      } catch (error) { reject(error); }
    });
    req.on('error', reject);
    req.setTimeout(3000, () => req.destroy(Error('Fixture request timeout')));
    req.end();
  });

  try {
    assert.deepEqual(await request('Bearer fixture-only'), { status: 404, cacheControl: 'no-store', body: { error: 'not-found' } });
    assert.deepEqual(await request(), { status: 401, cacheControl: 'no-store', body: { error: 'unauthorized' } });
    assert.equal(admit.mock.callCount(), 0);
  } finally {
    await new Promise<void>((resolve, reject) => server.close(error => error ? reject(error) : resolve()));
    setup.close();
    assert.equal(outbound, 0);
  }
});
