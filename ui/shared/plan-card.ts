// A click on Open on a report card in the chat: which plan it names, and where that plan is now.
import { isGuestToolItem, type GuestItem } from '@openchamber/sdk';
import { identifier } from '../../shared/progress.ts';
import type { InterfaceLanguage } from './i18n.ts';
import type { PlanView, StoreRead } from './model.ts';
import { readList, readSearchState, type ReadFailure, type ServiceHost } from './source.ts';

/** `rev` only tells two cards of one plan apart; the current plan is always shown. */
export type CardItem = { kind: 'card'; plan: string; rev: string };
export type CardTarget = Pick<PlanView, 'sourceId' | 'id'>;

/** The manifest writes the value as the plan ID, one space and the report's revision. */
export function cardItem(value: GuestItem): CardItem | null {
  if (!isGuestToolItem(value) || value.tool !== 'agent_progress_report' || typeof value.value !== 'string') return null;
  const [plan, rev, ...rest] = value.value.split(' ');
  return !rest.length && identifier(plan) && /^\d{1,16}$/.test(rev ?? '') ? { kind: 'card', plan, rev } : null;
}

const gone: ReadFailure = { kind: 'not-found', code: 'CARD_GONE', message: 'No recorded plan has the ID on this card.' };
const ambiguous: ReadFailure = { kind: 'not-found', code: 'CARD_AMBIGUOUS', message: 'Several OpenCode setups recorded a plan with the ID on this card.' };
/** GET /v1/search-state admits 50 keys. */
const SOURCES = 50;

/**
 * A plan ID is unique within one OpenCode setup, whatever the project or worktree. This OpenCode's own plan
 * is the one the card came from; one deleted here is gone, never replaced by its namesake. Only an ID this
 * setup never recorded is looked up in the others, and only a single match opens.
 */
export async function locateCardPlan(host: ServiceHost, plan: string, known: StoreRead | null): Promise<{ target: CardTarget } | { failure: ReadFailure }> {
  let read = known;
  if (!read) {
    const list = await readList(host, {}, 1);
    if (!list.ok) return { failure: list.failure };
    read = list.read;
    if (!read) return { failure: { kind: 'unavailable', code: 'NOT_READY', message: 'The progress service is not ready.' } };
  }
  const own = read.binding.sourceId;
  const others = read.sources.map(s => s.id).filter(id => id !== own);
  const sources = own === null ? others : [own, ...others];
  if (!sources.length) return { failure: gone };
  let hit: string | null = null;
  // Only the last answer proves that a plan is nowhere, or in one place.
  for (let start = 0; start < sources.length; start += SOURCES) {
    const result = await readSearchState(host, read.storeId, sources.slice(start, start + SOURCES).map(source => ({ source, plan })));
    if (!result.ok) return { failure: result.failure };
    for (const row of result.state.data) {
      if (row.source === own) {
        if (row.exists) return { target: { sourceId: own, id: plan } };
        if (row.cleanup.state === 'deleted') return { failure: gone };
      } else if (row.exists) {
        if (hit !== null) return { failure: ambiguous };
        hit = row.source;
      }
    }
  }
  return hit === null ? { failure: gone } : { target: { sourceId: hit, id: plan } };
}

export const CARD_COPY = {
  en: { scope: 'This plan was opened from the chat.', gone: 'This plan was opened from the chat, but it no longer exists.', ambiguous: 'More than one plan has this ID, so none was opened.' },
  ru: { scope: 'Этот план открыт из чата.', gone: 'Этот план был открыт из чата, но его больше нет.', ambiguous: 'Этот ID есть у нескольких планов, поэтому ни один не открыт.' },
  'zh-CN': { scope: '此计划是从聊天中打开的。', gone: '此计划是从聊天中打开的，但它已不存在。', ambiguous: '有多个计划使用此 ID，因此未打开任何计划。' },
} satisfies Record<InterfaceLanguage, Record<'scope' | 'gone' | 'ambiguous', string>>;

/** The short reason a card opened nothing, or null when the read itself failed. */
export const cardProblem = (failure: ReadFailure, language: InterfaceLanguage): string | null =>
  failure.code === ambiguous.code ? CARD_COPY[language].ambiguous : failure.kind === 'not-found' ? CARD_COPY[language].gone : null;
