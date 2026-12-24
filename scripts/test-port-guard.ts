/** Preloaded into every test group that runs beside the serial Setup-port group (see
 * `scripts/test-plan.ts`). Setup ports come from hashed folder names, so a file that takes
 * one in a parallel group now and then takes the port of a fixture in the serial group, and
 * that test fails with `managed-step-port-busy`. Refuse the port instead: such a file then
 * fails every time, and the message says where it belongs. */
import { Server } from 'node:net';

const FIRST = 25000, LAST = 28999; // The range of `writerTargetPort` in `shared/platform.ts`.
const listen = Server.prototype.listen;
Server.prototype.listen = function (this: Server, ...args: unknown[]) {
  const options = args[0], port = Number(typeof options === 'object' && options ? (options as { port?: unknown }).port : options);
  if (port >= FIRST && port <= LAST) {
    const message = `Setup port ${port} taken outside the serial group: add this test file to fenceTests in scripts/ci-backend.ts`;
    process.stderr.write(`${message}\n`);
    throw new Error(message);
  }
  return Reflect.apply(listen, this, args) as Server;
} as typeof listen;
