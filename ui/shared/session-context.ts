// Pure validation for the panel's host-supplied items. The app owns their lifetime.
import { citationToken, mentionCode } from '../../shared/mention-citation.ts';
import { PANEL_ID } from './config.ts';
import { projectFor, type LiveSnapshot } from './live.ts';
import { directoryKey } from './path.ts';
import type { StoreRead } from './model.ts';
import { cardItem, type CardItem } from './plan-card.ts';
import type { GuestItem } from '@openchamber/sdk';

export type ProgressTarget = { id: string; directory: string };
export type MentionItem = { kind: 'mention'; code: string; token: string };
export type ProgressItem = { kind: 'ordinary' } | { kind: 'invalid' } | { kind: 'target'; target: ProgressTarget } | MentionItem | CardItem;
/** An answer typed on the board, for this rail to add to the chat of `session` (needs-you-reply.ts). `draft` names it through every edit. */
export type ReplyItem = { id: string; at: number; session: string; row: string; revision: number | null; draft: string; head: string; answer: string };
export type ProgressContextState = 'checking' | 'unavailable' | 'invalid';
const bounded = (v: unknown, max: number): v is string => typeof v === 'string' && !!v.trim() && v.length <= max && !/[\u0000-\u001f\u007f]/u.test(v);

/** Only this extension's own hand-over, whole and within its limits. */
export function replyItem(value: unknown): ReplyItem | null {
  const v = value as { providerId?: unknown; id?: unknown; data?: unknown } | null | undefined;
  if (typeof v !== 'object' || v?.providerId !== PANEL_ID || !v.data || typeof v.data !== 'object') return null;
  const { reply, at, session, row, revision, draft, head, answer } = v.data as Record<string, unknown>;
  const count = (n: unknown): n is number => Number.isSafeInteger(n) && (n as number) >= 0, text = (t: unknown, max: number): t is string => typeof t === 'string' && !!t.trim() && t.length <= max;
  if (reply !== 1 || !count(at) || v.id !== `reply-${at}` || !bounded(session, 200) || !bounded(row, 4096) || revision !== null && !count(revision) || !bounded(draft, 64) || !text(head, 2000) || !text(answer, 14_000)) return null;
  return { id: v.id, at, session, row, revision, draft, head, answer };
}

export function progressItem(value: unknown): ProgressItem {
  // An answer from the board never changes what the rail shows.
  if (value === null || value === undefined || replyItem(value)) return { kind: 'ordinary' };
  if (typeof value !== 'object' || Array.isArray(value)) return { kind: 'invalid' };
  const v = value as Record<string, unknown>;
  if (v.kind === 'tool') return cardItem(value as GuestItem) ?? { kind: 'invalid' };
  // The host passes the selected citation and its already-resolved model text.
  // Never trust the snapshot text as a reading or use the short code alone.
  if (v.providerId === PANEL_ID && v.action === undefined && (v.kind === undefined || v.kind === 'issue')) {
    const token = citationToken(v.url);
    if (token && mentionCode(v.id)) return { kind: 'mention', code: v.id, token };
  }
  if (v.kind !== 'session' || v.action !== 'open-progress' || !bounded(v.sessionId, 200) || !bounded(v.directory, 4096)) return { kind: 'invalid' };
  if (!/^(?:\/|[a-z]:[\\/]|\\\\)/iu.test(v.directory)) return { kind: 'invalid' };
  // Titles and transcripts are deliberately not retained or used as identity.
  return { kind: 'target', target: { id: v.sessionId, directory: v.directory } };
}

export function progressTargetState(target: ProgressTarget, live: LiveSnapshot): ProgressContextState | null {
  if (live.projectsState === 'loading' || live.projectsState === 'off') return 'checking';
  if (live.projectsState !== 'ready') return 'unavailable';
  const project = projectFor(target.directory, live);
  if (!project) return [...live.worktrees.values()].some(v => v.state === 'loading') ? 'checking' : 'unavailable';
  const entry = live.sessions.get(project.id);
  if (!entry || entry.state === 'loading') return 'checking';
  if (entry.state !== 'ready') return 'unavailable';
  // Require exactly one current identity, not findSession's first same-ID row.
  const hits = [...live.sessions.values()].filter(v => v.state === 'ready').flatMap(v => v.records).filter(v => v.id === target.id);
  if (hits.length !== 1 || hits[0].projectId !== project.id || directoryKey(hits[0].directory) !== directoryKey(target.directory)) return 'unavailable';
  const coverage = entry.coverage?.filter(v => directoryKey(v.directory) === directoryKey(target.directory));
  return coverage?.length === 1 && coverage[0].state === 'ready' ? null : 'unavailable';
}

/** Source filtering is deliberate: a foreign same-spelled session is not this host target. */
export function progressTargetRead(read: StoreRead): StoreRead | null {
  if (read.truncated || !read.binding.verified || !read.binding.sourceId || !read.sources.some(s => s.id === read.binding.sourceId && s.verified)) return null;
  return { ...read, plans: read.plans.filter(p => p.sourceId === read.binding.sourceId) };
}
