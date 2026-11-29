import { once } from 'node:events';
import type { AddressInfo } from 'node:net';
import { SESSION_EVENTS_PATH, SESSION_EVENTS_WIRE_VERSION } from '@openchamber/sdk';
import { createProgressServer } from '../../service/server.ts';
import type { OnTurnEvent } from '../../service/turn-event-ingress.ts';
import type { TurnObservations } from '../../service/turn-observations.ts';
import type { Store } from '../../shared/store.ts';

export const TURN_EVENT_DIRECTORY = '/fixture/project';
export const TURN_EVENT_AT = Date.UTC(2026, 0, 1, 9, 1);

export function turnEventWire() {
  return {
    v: SESSION_EVENTS_WIRE_VERSION,
    requestId: 'delivery-fixture',
    event: {
      id: 'event-fixture',
      type: 'turn-finished',
      at: TURN_EVENT_AT,
      session: { id: 'coordinator-alpha', parentId: null as string | null },
      project: { directory: TURN_EVENT_DIRECTORY as string | null },
      linked: [{ url: 'https://example.invalid/do-not-forward' }],
    },
  };
}

export async function startTurnEventService(onTurnEvent: OnTurnEvent, store?: Store, observations?: TurnObservations) {
  const token = 'fixture-local-bearer';
  const server = createProgressServer(store, token, undefined, undefined, onTurnEvent, observations);
  server.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const port = (server.address() as AddressInfo).port;
  return {
    request(body: BodyInit | undefined, options: { method?: string; token?: string; path?: string; signal?: AbortSignal } = {}) {
      return fetch(`http://127.0.0.1:${port}${options.path ?? SESSION_EVENTS_PATH}`, {
        method: options.method ?? 'POST', headers: { authorization: `Bearer ${options.token ?? token}` },
        body, signal: options.signal ?? AbortSignal.timeout(4_000),
      });
    },
    stop: () => new Promise<void>((resolve, reject) => {
      server.close(error => error ? reject(error) : resolve());
      server.closeAllConnections();
    }),
  };
}
