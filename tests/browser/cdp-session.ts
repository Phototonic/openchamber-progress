// For drivers that send each browser command through cdp.ts: starts the driver's own fixture
// server on a free port and a headless Chromium with a fresh profile, and opens the fixture page.
// Both stop when this process exits. Never attaches to a running browser.
import { spawn, type ChildProcess } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { option } from './driver-options.ts';
import { chromiumPath } from './phone-cdp.ts';

export async function startCdpSession(fixture: string, args: string[] = []): Promise<{ port: string; origin: string }> {
  const binary = chromiumPath(option('--chromium'));
  mkdirSync('/tmp/opencode', { recursive: true });
  const profile = mkdtempSync('/tmp/opencode/cdp-session-');
  const children: ChildProcess[] = [];
  process.on('exit', () => {
    const [server, chrome] = children;
    // The fixture stops its own services and removes its disposable stores.
    server?.kill('SIGTERM');
    if (chrome?.pid) try { process.kill(-chrome.pid, 'SIGKILL'); } catch { /* already gone */ }
    rmSync(profile, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 });
  });
  for (const [signal, code] of [['SIGINT', 130], ['SIGTERM', 143]] as const) process.on(signal, () => process.exit(code));

  const server = spawn(process.execPath, ['--experimental-strip-types', join('tests/browser', fixture), ...args], { stdio: ['ignore', 'pipe', 'inherit'] });
  children.push(server);
  const origin = await new Promise<string>((resolve, reject) => {
    let text = '';
    const timer = setTimeout(() => reject(new Error(`${fixture} did not start`)), 60_000);
    server.once('error', reject);
    server.once('exit', code => reject(new Error(`${fixture} exited early (${code})`)));
    server.stdout!.on('data', chunk => {
      const found = /(?:loopback port |127\.0\.0\.1:)(\d+)/.exec(text += String(chunk));
      if (found) { clearTimeout(timer); resolve(`http://127.0.0.1:${found[1]}`); }
    });
  });
  const chrome = spawn(binary, ['--headless=new', '--remote-debugging-port=0', '--remote-debugging-address=127.0.0.1', `--user-data-dir=${profile}`, '--no-first-run', '--no-default-browser-check', '--disable-extensions', '--disable-background-networking', '--disable-sync', '--window-size=1280,1000', `${origin}/`], { stdio: 'ignore', detached: true });
  children.push(chrome);
  let failed: Error | undefined;
  chrome.once('error', error => { failed = error; });
  const portFile = join(profile, 'DevToolsActivePort');
  let port = '';
  for (const end = Date.now() + 20_000; !port;) {
    if (failed || chrome.exitCode !== null || Date.now() > end) throw new Error('Chromium did not start its DevTools endpoint.', { cause: failed });
    if (existsSync(portFile)) port = readFileSync(portFile, 'utf8').split('\n')[0];
    if (!port) await new Promise(resolve => setTimeout(resolve, 50));
  }
  for (const end = Date.now() + 20_000; ;) {
    const pages = await (await fetch(`http://127.0.0.1:${port}/json/list`, { signal: AbortSignal.timeout(5_000) })).json() as { type: string; url: string; webSocketDebuggerUrl: string }[];
    const page = pages.find(p => p.type === 'page' && p.url.startsWith(origin));
    if (page && await loaded(page.webSocketDebuggerUrl)) break;
    if (Date.now() > end) throw new Error(`${fixture} did not load in Chromium`);
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  // Neither child may keep the finished driver running.
  server.unref(); chrome.unref();
  (server.stdout as unknown as { unref: () => void }).unref();
  return { port, origin };
}

async function loaded(url: string): Promise<boolean> {
  const socket = new WebSocket(url);
  try {
    return await new Promise<boolean>((resolve, reject) => {
      socket.onerror = () => reject(new Error('DevTools connection failed'));
      socket.onmessage = event => resolve(JSON.parse(String(event.data)).result?.result?.value === true);
      socket.onopen = () => socket.send(JSON.stringify({ id: 1, method: 'Runtime.evaluate', params: { expression: "Boolean(window.qa&&document.readyState==='complete')", returnByValue: true } }));
    });
  } finally { socket.close(); }
}
