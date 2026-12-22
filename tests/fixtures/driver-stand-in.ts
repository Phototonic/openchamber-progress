// Stands in for a browser driver in tests/browser/driver-manifest.test.ts. DRIVER_STAND_IN picks what it does.
import { spawn } from 'node:child_process';

const mode = process.env.DRIVER_STAND_IN;
if (mode === 'fail') { console.log('said this'); process.exit(3); }
if (mode === 'abandon') {
  // Gone before the runner's next look, with a child it never saw.
  const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' });
  child.unref();
  console.log(child.pid);
  process.exit(0);
}
if (mode === 'grow') {
  const kept = Buffer.alloc(300 * 1024 ** 2, 1);
  setTimeout(() => console.log(kept.length), 60_000);
} else {
  // Like a driver's Chromium: a child in a session of its own, which nobody stops.
  const child = spawn('sleep', ['60'], { detached: true, stdio: 'ignore' });
  child.unref();
  console.log(child.pid);
  setTimeout(() => {}, mode === 'hang' ? 60_000 : 1_200);
}
