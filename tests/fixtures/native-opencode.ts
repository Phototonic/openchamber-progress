/** The OpenCode process a started web host owns, found the same way on every supported host. */
import assert from 'node:assert/strict';
import fs from 'node:fs';

type Host = { getOpenCodePort(): number; getOpenCodeProcessInfo(): { managed: boolean; pid: number | null; port?: number | null } };
export type NativeOpenCode = { pid: number; port: number; env: Record<string, string> };

/** Up to 2.8.2 the host calls the OpenCode it started "managed" and names its process. From 2.9.0 it does neither,
 * so that word cannot show that a fixture talks to its own OpenCode and not to one that was already running. The
 * process table can: exactly one `serve` process runs the supplied binary with this fixture's own home folder.
 * Callers sign in with the password from that process, so a different server behind the port would refuse them. */
export function nativeOpenCode(host: Host, binary: string, home: string): NativeOpenCode {
  const supplied = fs.realpathSync(binary);
  const found = fs.readdirSync('/proc').filter(entry => /^\d+$/.test(entry)).flatMap(entry => {
    try {
      if (fs.realpathSync(`/proc/${entry}/exe`) !== supplied || !fs.readFileSync(`/proc/${entry}/cmdline`, 'utf8').split('\0').includes('serve')) return [];
      const env = Object.fromEntries(fs.readFileSync(`/proc/${entry}/environ`, 'utf8').split('\0').filter(Boolean)
        .map(item => [item.slice(0, item.indexOf('=')), item.slice(item.indexOf('=') + 1)]));
      return env.HOME === home ? [{ pid: Number(entry), env }] : [];
    } catch { return []; } // Gone, or another account's process.
  });
  assert.equal(found.length, 1, 'the host runs exactly the supplied OpenCode');
  const port = host.getOpenCodePort(), info = host.getOpenCodeProcessInfo();
  assert.ok(Number.isSafeInteger(port) && port > 0, 'the host knows the port of its OpenCode');
  // A host that does name the process must name this one.
  if (info.managed) assert.deepEqual([info.pid, info.port ?? port], [found[0]!.pid, port], 'the host names the OpenCode it runs');
  return { ...found[0]!, port };
}
