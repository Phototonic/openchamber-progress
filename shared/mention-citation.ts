/** Public documentation destination, not a plan address or read capability. */
export const MENTION_CITATION_PREFIX = 'https://github.com/Phototonic/openchamber-progress/blob/main/docs/ui.md#composer-mentions-and-session-actions:~:ap-ref=';

export function mentionCode(value: unknown): value is string {
  return typeof value === 'string' && /^p[0-9a-z]{5}$/.test(value);
}

export function mentionToken(value: unknown): value is string {
  return typeof value === 'string' && /^[0-9a-f]{32}$/.test(value);
}

export function citationToken(url: unknown): string | null {
  if (typeof url !== 'string' || !url.startsWith(MENTION_CITATION_PREFIX)) return null;
  const token = url.slice(MENTION_CITATION_PREFIX.length);
  return mentionToken(token) ? token : null;
}
