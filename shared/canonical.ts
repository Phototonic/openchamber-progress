import { createHash } from 'node:crypto';

/** Stable JSON identity shared by plan mutations and run capture. */
export function canonical(value: unknown): string {
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.entries(value).sort(([a],[b]) => a.localeCompare(b)).map(([k,v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
  return JSON.stringify(value);
}
export function digest(value: string | Uint8Array) { return createHash('sha256').update(value).digest('hex'); }
