import fs from 'node:fs';

class UnterminatedObserverRecord extends SyntaxError {}

/** The native observer appends newline-framed JSON while the driver reads it. */
export function readActivityEvents(root: string, settled = false): any[] {
  const file = `${root}/events.jsonl`;
  if (!fs.existsSync(file)) return [];
  const text = fs.readFileSync(file, 'utf8');
  const end = text.lastIndexOf('\n') + 1;
  if (settled && end !== text.length) throw new UnterminatedObserverRecord('Unterminated native observer record');
  // A live read may stop in the record being appended. Only the unterminated
  // tail is provisional; parse every complete line, including malformed ones.
  return text.slice(0, end).split('\n').filter(Boolean).map(line => JSON.parse(line));
}

/** Call only after the writer exits; persist a fixed failure without logging data. */
export function readSettledActivityEvents(root: string, report: { pass?: boolean; observerRecords?: 'unterminated' | 'malformed' }): any[] {
  try {
    return readActivityEvents(root, true);
  } catch (error) {
    report.observerRecords = error instanceof UnterminatedObserverRecord ? 'unterminated' : 'malformed';
    report.pass = false;
    return [];
  }
}
