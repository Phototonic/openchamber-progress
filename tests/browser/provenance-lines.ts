import { loadUi } from './ui-modules.ts';

const { rowFacts } = loadUi('ui/shared/components.ts').internals;

type Blocker = { mode: 'direct' | 'parent-relay'; reporter: string; attributed: string };
/**
 * The provenance lines an opened blocked task shows, produced by the interface itself (`rowFacts`): the blocker
 * details' reporter and, optionally, the one task report with the same or another tuple. Session labels are the ids.
 */
export function provenanceLines(locale: 'en' | 'ru' | 'zh-CN', details: Blocker, report?: Blocker): string[] {
  const reportedBlocker = { state: 'reported', category: 'review', reason: 'Why', nextAction: 'Next', mode: details.mode, reporterSessionId: details.reporter, attributedSessionId: details.attributed };
  const item = { id: 'a', kind: 'task', title: 'Task', status: 'blocked', reportedBlocker };
  const contributions = report ? [{ revision: 1, mode: report.mode, reporterSessionId: report.reporter, attributedSessionId: report.attributed, itemIds: ['a'] }] : [];
  const p = { plan: { key: 'source/plan', sourceId: 'source', lifecycle: 'active' }, detail: { items: [item], links: [], contributions },
    env: { locale, boundSource: null }, entries: new Map(), unlocks: null, who: null, discoveries: new Map(), byId: new Map(),
    label: (id: string) => id, compareSession: null, trusted: false };
  const { dl } = rowFacts(p, { item, state: 'blocked', visibility: 'match' });
  return dl.querySelectorAll('.ap-rfacts-lines').flatMap((n: any) => n.childNodes.map((line: any) => line.textContent));
}
