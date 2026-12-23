// The selected task's details: status, readiness note, proven session activity and recorded relationships.
import { canAssumeCompletion } from './completion-preview.ts';
import { button, el, testid } from './components.ts';
import type { MapCanvas } from './dependency-map-canvas.ts';
import { blockerPart, readinessNote } from './dependency-map-copy.ts';
import { icon, mark, markOf, type Status } from './dependency-map-drawing.ts';
import type { PlanMapReading } from './dependency-map-reading.ts';

/** `panel`: the selection panel's width over the canvas (0: stacked). `focusNext`: a read-only map's card to focus after the next paint. */
export function planInspector(canvas: MapCanvas, read: PlanMapReading, panel: number, focusNext: (id: string) => void) {
  const {
    v, layout, language, c, marks, plan, byId, tasks, stateWord, facts, childProgress, guidance, ancestors, inGroup,
    match, visible, edges, previewAvailable, assumed, previewCopy, setAssumed, externalPrereqs, externalDependents,
    unknownLabel, externalKey, unlocking, externalUnlocking, titleOf, attributionOf, selected,
  } = read;
  const { uid, binding } = canvas, b = v.interaction ?? null, st = b?.state() ?? null;
  // ── Inspector: literal text only; relationships are explicit records, never inferred.
  const inspector = testid(el('section', 'ap-map-inspector'), 'map-inspector');
  inspector.setAttribute('aria-labelledby', `${uid}-inspector`);
  const ih = el('h3', 'ap-h', c.selected); ih.id = `${uid}-inspector`;
  inspector.hidden = !selected;
  if (selected) {
    inspector.tabIndex = 0;
    // Every layout can scroll internally; preserve only this reading's same-task position.
    inspector.dataset.scrollKey = `map-inspector|${st?.identity ?? plan.key}|${selected.id}`;
    // Stale rail details omit cues such as the "Ready after this" lines on dependents.
    inspector.toggleAttribute('data-scroll-transient', v.frame === 'rail' && !v.current);
  }
  if (panel) {
    inspector.dataset.placement = 'over';
    inspector.style.width = `${panel}px`;
    // Shown only with a selection: no empty panel.
    if (!selected) inspector.hidden = true;
    else {
      // A focusable, labelled region so long content scrolls by keyboard; never modal.
      const head = el('div', 'ap-map-inspector-head');
      const close = testid(el('button', 'ap-map-tool ap-map-close'), 'map-inspector-close');
      close.type = 'button';
      close.append(icon('close'));
      close.setAttribute('aria-label', c.closeDetails);
      close.title = c.closeDetails;
      // The same clear-selection action as a background click: “Selection cleared.”, focus to the card.
      close.onclick = () => { binding()?.dispatch({ type: 'clear' }); };
      head.append(ih, close);
      inspector.append(head);
    }
  }
  if (!inspector.firstChild) inspector.append(ih);
  if (!selected) {
    inspector.dataset.selected = '';
    inspector.append(el('p', 'ap-note', tasks.length ? c.select : c.noInspect));
  } else {
    const id = selected.id, fact = facts?.get(id), kind = markOf(selected, fact, guidance);
    inspector.dataset.selected = id;
    const status = el('p', 'ap-map-card-status');
    status.dataset.mark = kind;
    status.append(mark(kind), el('span', 'ap-map-card-word', stateWord(selected, kind)));
    if (!visible.has(id)) status.append(el('span', 'ap-map-tag', c.hidden));
    inspector.append(status, el('p', 'ap-map-inspector-title', selected.title));
    if (!assumed && previewAvailable && canAssumeCompletion(selected.status)) {
      button(inspector, 'map-preview-start', previewCopy.start, () => setAssumed([id], true), 'ghost');
    }
    const note = readinessNote(selected, fact, guidance, language);
    if (note) inspector.append(el('p', 'ap-note', note));
    const factsList = el('dl', 'ap-map-facts');
    const fact2 = (label: string, value: string | Node) => { const d = el('div'); d.append(el('dt', '', label)); const dd = el('dd'); dd.append(value); d.append(dd); factsList.append(d); };
    const child = childProgress(id);
    if (child) fact2(child.label, testid(el('span', '', child.value), `map-child-fact-${id}`));
    if (selected.status === 'blocked') {
      const bl = selected.reportedBlocker;
      fact2(c.reason, blockerPart(bl, 'reason', language));
      fact2(c.next, blockerPart(bl, 'nextAction', language));
    }
    if (factsList.firstChild) inspector.append(factsList);
    // Who: verified assignment, link-only and unverified context, reports and session activity,
    // each as its own recorded fact. Never “unassigned” for a missing projection.
    const who = attributionOf(id);
    const ws = testid(el('div', 'ap-map-rel ap-map-who'), 'map-attribution');
    Object.assign(ws.dataset, { assignment: who.kind, live: who.live?.kind ?? '' });
    // Only proven current session activity belongs in the compact summary. Full assignment and
    // report provenance already lives in Troubleshooting → Advanced details.
    const whoList = el('dl', 'ap-map-facts');
    const row = (label: string, testId: string, lines: (string | Node)[], note: string | null = null) => {
      const d = testid(el('div'), testId); d.append(el('dt', '', label));
      const dd = el('dd');
      lines.forEach((line, n) => { if (n) dd.append(el('br')); dd.append(line); });
      if (note) dd.append(el('span', 'ap-map-who-note', note));
      d.append(dd); whoList.append(d);
    };
    let activity: string | Node = who.activity;
    if (who.live) {
      // The mark is decorative here: the words beside it say the same thing.
      const mark = el('span', 'ap-map-live-mark'); mark.dataset.live = who.live.kind; mark.setAttribute('aria-hidden', 'true');
      const words = el('strong', 'ap-map-who-live'); words.dataset.live = who.live.kind;
      words.append(mark, who.live.text);
      activity = words;
    }
    const latest = v.latest?.(id);
    if (who.live && who.session) {
      row(who.session, 'map-attribution-live', [activity]);
      ws.append(whoList);
      const open = v.sessionAction?.(v.attribution?.get(id)?.assignment?.childSessionId ?? '');
      if (latest) ws.append(latest);
      if (open) ws.append(open);
      inspector.append(ws);
    } else if (latest) inspector.append(latest);
    // Relationships: one row per recorded task (mark, title, a short state line). Empty sections are
    // left out. A dependent this task would unlock says so on its own row instead of its routine
    // “waiting” word; a word dropped from view stays in the row's accessible name.
    const unlockIds = new Set(unlocking(id)), unlockKeys = new Set(externalUnlocking(id));
    const relationList = (label: string, ids: readonly string[], testId: string, kindOf: 'upstream' | 'downstream',
      stubs: { key: string; status: Status | null }[]) => {
      const rows = ids.filter(rid => byId.has(rid));
      if (!rows.length && !stubs.length) return null;
      const sec = testid(el('div', 'ap-map-rel'), testId);
      sec.dataset.related = kindOf;
      sec.append(el('h4', 'ap-map-rel-h', label));
      const ul = el('ul', 'ap-map-rel-list');
      // Upstream rows always show their state. Downstream rows keep a routine word (waiting, or not
      // started while the map updates) for screen readers only, so routine rows stay quiet.
      const sub = (word: string, quiet: boolean, unlocks: boolean, hidden: boolean) => {
        const line = el('span', 'ap-map-rel-sub');
        const lead = el('span', 'ap-sr', `${word}${language === 'zh-CN' ? '，' : ', '}`);
        if (unlocks) line.append(lead, c.readyAfter);
        else if (quiet && hidden) line.append(lead, c.hidden);
        else if (quiet) { line.append(word); line.className = 'ap-sr'; }
        else line.append(word);
        if (hidden && (unlocks || !quiet)) line.append(c.hiddenSuffix);
        return line;
      };
      for (const rid of rows) {
        const r = byId.get(rid)!;
        const li = el('li');
        const rk = markOf(r, facts?.get(rid), guidance);
        const btn = testid(el('button', 'ap-map-rel-item'), `map-relation-${rid}`);
        btn.type = 'button';
        btn.append(mark(rk));
        const text = el('span', 'ap-map-rel-text');
        const unlocks = kindOf === 'downstream' && unlockIds.has(rid);
        if (unlocks) li.dataset.unlocks = '';
        text.append(el('span', 'ap-map-rel-title', r.title),
          sub(stateWord(r, rk), kindOf === 'downstream' && (rk === 'waiting' || rk === 'pending'), unlocks, !visible.has(rid)));
        btn.append(text);
        btn.onclick = () => {
          // Reveal only what hides the requested task, then select it and move focus there.
          if (b) { b.dispatch({ type: 'relation', id: rid }); return; }
          if (match && !match(r)) v.onStatus('all');
          if (!inGroup(rid)) v.onGroup(null);
          focusNext(rid); v.onSelect(rid);
        };
        li.append(btn); ul.append(li);
      }
      for (const stub of stubs) {
        const li = testid(el('li', 'ap-map-rel-text'), 'map-external-stub');
        li.dataset.depState = stub.status ?? 'unknown';
        const unlocks = kindOf === 'downstream' && unlockKeys.has(stub.key);
        if (unlocks) li.dataset.unlocks = '';
        li.append(el('span', 'ap-map-rel-title', stub.key), sub(stub.status ? marks[stub.status] : unknownLabel, false, unlocks, false));
        ul.append(li);
      }
      sec.append(ul);
      return sec;
    };
    const upstream = layout ? edges.filter(([, b]) => b === id).map(([a]) => a) : [];
    // An unlocked task is always a direct dependent; the union only guards against losing one.
    const downstream = [...new Set([...(layout ? edges.filter(([a]) => a === id).map(([, b]) => b) : []), ...unlockIds])];
    const order = (ids: string[]) => layout ? [...layout.order.filter(n => ids.includes(n)), ...ids.filter(n => !layout.order.includes(n))] : ids;
    const prerequisites = relationList(c.prerequisites, order(upstream), 'map-prerequisites', 'upstream',
      externalPrereqs.filter(r => r.item === id).map(r => ({ key: externalKey(r.target), status: v.current ? r.observed?.status ?? null : null })));
    const dependents = relationList(c.dependents, order(downstream), 'map-dependents', 'downstream',
      externalDependents.filter(r => r.item === id).map(r => ({ key: externalKey(r.dependent), status: v.current ? r.observed?.status ?? null : null })));
    if (prerequisites) inspector.append(prerequisites);
    if (dependents) inspector.append(dependents);
    // Ancestor groups' own recorded prerequisites: labelled group metadata, never task arrows.
    const owned = ancestors(id).filter(g => g.kind === 'group' && g.dependencies?.length);
    if (owned.length) {
      const g = testid(el('div', 'ap-map-rel'), 'map-group-prerequisites');
      g.append(el('h4', 'ap-map-rel-h', c.groupPrerequisites));
      for (const o of owned) g.append(el('p', 'ap-note', c.groupLine(o.title, (o.dependencies ?? []).map(titleOf).join('; '))));
      inspector.append(g);
    }
  }
  return inspector;
}
