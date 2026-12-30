import type { ReadingView, ViewContext } from './view-context.ts';
import type { DigestReference } from '../../shared/change-digest.ts';
import type { HistoryMapVisit, PlanView } from './model.ts';
import type { MapSnapshot } from './dependency-map.ts';
import { el, testid } from './components.ts';
import { readTaskHistory } from './source.ts';

export type HistoryMapLink = (row: HTMLElement, origin: 'report' | 'revision' | 'digest', item: string, revision: number, reference?: DigestReference) => void;

const COPY = {
  en: {
    show: 'Show on map',
    back: 'Back to History',
    checking: 'Checking task history…',
    removed: 'This task is no longer on the current map.',
    unavailable: 'The current map could not be verified for this entry.',
    context: (event: number, current: number) => `History event at revision ${event}. Map shows current dependencies at revision ${current}.`,
    changed: (n: number) => `The plan changed while viewing the map. The event was recorded at revision ${n}.`,
    opening: 'Opening the current map…',
  },
  ru: {
    show: 'Показать на карте',
    back: 'Назад к истории',
    checking: 'Проверка истории задачи…',
    removed: 'Этой задачи больше нет на текущей карте.',
    unavailable: 'Не удалось проверить текущую карту для этой записи.',
    context: (event: number, current: number) => `Запись истории из ревизии ${event}. На карте текущие зависимости из ревизии ${current}.`,
    changed: (n: number) => `План изменился. Событие записано в ревизии ${n}.`,
    opening: 'Открытие текущей карты…',
  },
  'zh-CN': {
    show: '在依赖图上显示',
    back: '返回历史',
    checking: '正在检查任务历史…',
    removed: '此任务已不在当前依赖图上。',
    unavailable: '无法为此条目核实当前依赖图。',
    context: (event: number, current: number) => `历史事件来自修订 ${event}。依赖图显示修订 ${current} 的当前依赖关系。`,
    changed: (n: number) => `计划已更改。此事件记录于修订 ${n}。`,
    opening: '正在打开当前依赖图…',
  },
};

function mapEvent(r: DigestReference) {
  if (r.facets.includes('blocked') || r.facets.includes('unblocked')) return true;
  const before = r.before?.dependencies ?? [], after = r.after?.dependencies ?? [];
  return before.length !== after.length || before.some(id => !after.includes(id));
}

function focusOrigin(root: HTMLElement, visit: HistoryMapVisit) {
  const target = root.querySelector<HTMLElement>(`[data-testid="${CSS.escape(visit.origin)}"]`);
  if (!target) return false;
  for (let fold = target.closest('details'); fold; fold = fold.parentElement?.closest('details') ?? null) fold.open = true;
  target.focus();
  return true;
}

/** The board's digest may reload on re-entry. Keep the pending return only while focus is parked on History. */
export function restoreHistoryMapFocus(root: HTMLElement, reading: ReadingView | null) {
  const visit = reading?.current()?.historyMap;
  if (!reading || !visit?.restoreFocus) return;
  const tab = root.querySelector<HTMLElement>('[data-testid="plan-view-history"] button');
  if (tab && document.hasFocus() && document.activeElement === tab && tab.getAttribute('aria-pressed') === 'true') {
    if (!focusOrigin(root, visit)) {
      if (root.querySelector('[data-testid="digest-loading"]')) return;
      root.querySelector<HTMLElement>(`[data-testid="inspect-revision-${visit.revision}"] button`)?.focus();
    }
  }
  reading.remember({ historyMap: visit.phase === 'returning' ? null : { ...visit, restoreFocus: false } });
}

export function historyMapReading<U>(vc: ViewContext<U>, plan: PlanView, open: (item: string) => void, history: () => void) {
  const reading = vc.reading, read = vc.read, copy = COPY[vc.env.locale];
  const detail = vc.detailResult(plan);
  const current = detail?.result.ok && detail.result.plan.revision === plan.revision ? detail.result.detail : null;
  let items: Set<string> | undefined;
  const visit = reading?.historyMap;
  const pinned = (v: HistoryMapVisit) => v.through === plan.revision && v.cleanup === (plan.cleanup?.revision ?? 0);
  const back = (failure?: 'removed' | 'unavailable' | 'changed') => {
    if (!reading || !visit) return;
    history();
    const next: HistoryMapVisit = { ...visit, phase: failure ?? 'returning' };
    reading.set({ historyMap: failure ? next : null }, root => {
      if (!document.hasFocus() || focusOrigin(root, visit)) return;
      const tab = root.querySelector<HTMLElement>('[data-testid="plan-view-history"] button');
      if (visit.origin.startsWith('history-map-digest-') && root.querySelector('[data-testid="digest-loading"]')) {
        tab?.focus();
        reading.remember({ historyMap: { ...next, restoreFocus: true } });
      } else {
        const revision = root.querySelector<HTMLElement>(`[data-testid="inspect-revision-${visit.revision}"] button`);
        (revision ?? tab)?.focus();
      }
    });
  };
  const link: HistoryMapLink = (row, kind, item, revision, ref) => {
    if (!reading || !read || (ref && !mapEvent(ref))) return;
    const origin = `history-map-${kind}-${revision}-${item}`;
    const verified = vc.env.view.fresh && current && detail && revision <= plan.revision && vc.health?.planGraph === 1;
    if (current && !items) items = new Set(current.items.filter(i => i.kind === 'task').map(i => i.id));
    const missing = !!items && !items.has(item);
    const active = visit?.origin === origin && pinned(visit) ? visit.phase : null;
    const failure = missing || active === 'removed' ? 'removed' : !verified ? 'unavailable' : null;
    const action = testid(el(failure ? 'span' : 'button', failure ? 'ap-note' : 'ap-activity-button', failure ? copy[failure] : copy.show), origin);
    row.append(action);
    if (!(action instanceof HTMLButtonElement)) { action.tabIndex = -1; return; }
    action.type = 'button';
    if (active === 'checking' || active === 'unavailable') {
      const note = el('span', 'ap-note', copy[active]); note.setAttribute('role', 'status'); row.append(note);
    }
    action.onclick = async () => {
      const claim: HistoryMapVisit = { origin, item, revision, through: plan.revision, cleanup: plan.cleanup?.revision ?? 0, phase: 'checking' };
      const show = () => { reading.set({ historyMap: { ...claim, phase: 'opening' }, preview: null }); open(item); };
      if (!verified || !detail.current()) return;
      // The task-specific endpoint already limits its rows to the current lifetime.
      const revisions = vc.history(plan);
      const sameStructure = revisions?.state === 'ready' && revisions.value.entries.some(
        entry => entry.revision === revision && entry.structuralRevision === plan.structuralRevision);
      if (kind === 'report' || revision === plan.revision || sameStructure) { show(); return; }
      if (vc.health?.taskHistory !== 1) { reading.set({ historyMap: { ...claim, phase: 'unavailable' } }); return; }
      action.focus({ preventScroll: true });
      reading.set({ historyMap: claim });
      const owns = () => {
        const focused = document.activeElement;
        return reading.current()?.historyMap === claim && detail.current() && document.hasFocus()
          && focused instanceof HTMLElement && focused.dataset.testid === origin && focused.getClientRects().length > 0;
      };
      const request = { storeId: read.storeId, binding: read.binding, source: plan.sourceId, plan: plan.id, through: plan.revision, cleanupRev: claim.cleanup };
      try {
        let cursor: string | undefined;
        do {
          const page = await readTaskHistory(vc.service(owns), request, item, cursor);
          if (!owns()) return;
          if (revision >= page.oldest) { show(); return; }
          if (!page.nextCursor) {
            reading.set({ historyMap: { ...claim, phase: page.complete ? 'removed' : 'unavailable' } }, root => {
              if (document.hasFocus()) focusOrigin(root, claim);
            });
            return;
          }
          cursor = page.nextCursor;
        } while (owns());
      } catch {
        if (reading.current()?.historyMap === claim) reading.set({ historyMap: { ...claim, phase: 'unavailable' } });
      } finally {
        // A replaced detail pin can retire the read without changing the reading identity.
        if (reading.current()?.historyMap === claim) reading.set({ historyMap: null });
      }
    };
  };
  return { link, back, visiting: visit?.phase === 'opening' || visit?.phase === 'shown',
    cancel: () => { if (reading?.current()?.historyMap) reading.remember({ historyMap: null }); },
    historyNotice() {
      if (visit?.phase !== 'changed') return null;
      const note = testid(el('p', 'ap-note', copy.changed(visit.revision)), 'history-map-changed');
      note.setAttribute('role', 'status');
      return note;
    },
    map(host: HTMLElement, { snapshot, selected }: { snapshot: MapSnapshot; selected: string | null }) {
      if (!reading || !visit || (visit.phase !== 'opening' && visit.phase !== 'shown')) return;
      if (!pinned(visit)) { back('changed'); return; }
      if (snapshot.failure || ['unavailable','not-found','error'].includes(snapshot.state)) { back('unavailable'); return; }
      if (snapshot.current && !snapshot.picture?.facts.tasks.has(visit.item)) { back('removed'); return; }
      if (visit.phase === 'opening' && snapshot.current && selected === visit.item) {
        reading.remember({ historyMap: { ...visit, phase: 'shown' } });
      }
      const message = snapshot.current && snapshot.picture ? copy.context(visit.revision, snapshot.picture.graph.revision) : copy.opening;
      const bar = testid(el('div', 'ap-history-map-context'), 'history-map-context');
      const button = testid(el('button', 'ap-activity-button', copy.back), 'history-map-back');
      button.type = 'button'; button.onclick = () => back();
      bar.append(el('span', 'ap-note', message), button); host.prepend(bar);
    },
  };
}
