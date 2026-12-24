// The selected task's details, compact enough for the row under the canvas: its mark, title and action, one line of state,
// who and how long, what blocks it, and its recorded relationships as chips.
import { canAssumeCompletion } from './completion-preview.ts';
import { button, el, testid } from './components.ts';
import type { MapCanvas } from './dependency-map-canvas.ts';
import { blockerPart, readinessNote } from './dependency-map-copy.ts';
import { icon, mark, whoBadge, type Status } from './dependency-map-drawing.ts';
import type { MapMoment, PlanMapReading } from './dependency-map-reading.ts';

/** `focusNext`: a read-only map's card to focus after the next paint. `moment`: the time the map shows, or null for now. */
export function planInspector(canvas: MapCanvas, read: PlanMapReading, focusNext: (id: string) => void, moment: MapMoment | null = null) {
  const {
    v, layout, language, c, marks, plan, byId, tasks, facts, childProgress, guidance, ancestors, inGroup,
    match, visible, edges, previewAvailable, assumed, previewCopy, setAssumed, externalPrereqs, externalDependents,
    unknownLabel, externalKey, unlocking, externalUnlocking, titleOf, attributionOf, whoOf, shownState, shownFacts, selected,
  } = read;
  const { uid, binding } = canvas, b = v.interaction ?? null, st = b?.state() ?? null;
  // Literal text only; relationships are explicit records, never inferred.
  const inspector = testid(el('section', 'ap-map-inspector'), 'map-inspector');
  inspector.hidden = !selected;
  const heading = el('h3', 'ap-map-inspector-title', selected?.title ?? c.selected); heading.id = `${uid}-inspector`;
  inspector.setAttribute('aria-labelledby', heading.id);
  if (!selected) {
    heading.className = 'ap-sr';
    inspector.dataset.selected = '';
    inspector.append(heading);
  } else {
    const id = selected.id, fact = facts?.get(id), state = shownState(selected, moment), kind = state.kind;
    // A focusable, labelled region so long content scrolls by keyboard; never modal.
    inspector.tabIndex = 0;
    // Every layout can scroll internally; preserve only this reading's same-task position.
    inspector.dataset.scrollKey = `map-inspector|${st?.identity ?? plan.key}|${id}`;
    // Stale rail details omit cues such as the "Ready after this" lines on dependents.
    inspector.toggleAttribute('data-scroll-transient', v.frame === 'rail' && !v.current);
    inspector.dataset.selected = id;
    inspector.dataset.mark = kind;
    // What the reader can do stands beside the title, except an answer to the agent that waits: that box is below, beside the request.
    const answer = moment ? null : v.answer?.(id) ?? null;
    const head = el('div', 'ap-map-inspector-head'), actions = el('div', 'ap-map-inspector-actions');
    head.append(mark(kind), heading, actions);
    const who = attributionOf(id), named = whoOf(id);
    // The proven running session, or, for a task that waits for the person, the chat that asked.
    const session = who.live && who.session ? v.attribution?.get(id)?.assignment?.childSessionId : state.needs ? plan.ownerSessionId : null;
    // The empty box has the same action.
    const open = !moment && !answer && session ? v.sessionAction?.(session) : null;
    if (open) actions.append(open);
    if (b) {
      const close = testid(el('button', 'ap-map-tool ap-map-close'), 'map-inspector-close');
      close.type = 'button';
      close.append(icon('close'));
      close.setAttribute('aria-label', c.closeDetails);
      close.title = c.closeDetails;
      // The same clear-selection action as a background click: “Selection cleared.”, focus to the card.
      close.onclick = () => { binding()?.dispatch({ type: 'clear' }); };
      head.append(close);
    }
    inspector.append(head);
    // One line: the state in words, who and how long.
    const line = el('p', 'ap-map-card-status');
    line.dataset.mark = kind;
    line.append(el('span', 'ap-map-card-word', state.word));
    if (!moment) {
      const time = v.time?.(id), child = childProgress(id);
      if (named) {
        const name = el('span', 'ap-map-inspector-who');
        name.append(whoBadge(named.name), named.text);
        line.append(name);
      }
      if (time) { time.dataset.testid = 'map-detail-time'; line.append(time); }
      if (child) line.append(testid(el('span', '', `${child.label}: ${child.value}`), `map-child-fact-${id}`));
    }
    if (moment) {
      const past = shownFacts(id, moment);
      if (past.who) { const name = el('span', 'ap-map-inspector-who'); name.append(whoBadge(past.who.name), past.who.text); line.append(name); }
      if (past.time) line.append(el('span', '', past.time));
    }
    if (!visible.has(id)) line.append(el('span', 'ap-map-tag', c.hidden));
    inspector.append(line);
    if (!moment) {
      const note = readinessNote(selected, fact, guidance, language);
      if (note) inspector.append(el('p', 'ap-note', note));
      if (selected.status === 'blocked') {
        const facts = el('dl', 'ap-map-facts');
        for (const [label, part] of [[c.reason, 'reason'], [c.next, 'nextAction']] as const) {
          const row = el('div'); row.append(el('dt', '', label), el('dd', '', blockerPart(selected.reportedBlocker, part, language))); facts.append(row);
        }
        if (answer || v.answeredElsewhere?.(id)) { const ask = el('div', 'ap-map-ask'); ask.append(facts); if (answer) testid(ask, 'map-ask').append(answer); inspector.append(ask); } else inspector.append(facts);
      } else if (answer) inspector.append(answer);
      // Only proven session activity belongs in this summary. Full assignment and report provenance is in
      // Troubleshooting → Advanced details; a missing projection is never “unassigned”.
      const latest = v.latest?.(id);
      if (who.live && who.session) {
        const box = testid(el('div', 'ap-map-who'), 'map-attribution');
        Object.assign(box.dataset, { assignment: who.kind, live: who.live.kind });
        const activity = testid(el('p', 'ap-map-who-live'), 'map-attribution-live'), dot = el('span', 'ap-map-live-mark');
        activity.dataset.live = dot.dataset.live = who.live.kind;
        dot.setAttribute('aria-hidden', 'true');
        activity.append(dot, who.live.text);
        box.append(activity);
        if (latest) box.append(latest);
        inspector.append(box);
      } else if (latest) inspector.append(latest);
    }
    // Relationships: a chip per recorded task, with its mark; the state and what this task would unlock are in its name and
    // tooltip. Empty rows are left out.
    const unlockIds = new Set(moment ? [] : unlocking(id)), unlockKeys = new Set(moment ? [] : externalUnlocking(id));
    const comma = language === 'zh-CN' ? '，' : ', ';
    const relationList = (label: string, ids: readonly string[], testId: string, kindOf: 'upstream' | 'downstream',
      stubs: { key: string; status: Status | null }[]) => {
      const rows = ids.filter(rid => byId.has(rid));
      if (!rows.length && !stubs.length) return null;
      const sec = testid(el('div', 'ap-map-rel'), testId);
      sec.dataset.related = kindOf;
      sec.append(el('h4', 'ap-map-rel-h', label));
      const ul = el('ul', 'ap-map-rel-list');
      const chip = (into: HTMLElement, title: string, kind: Parameters<typeof mark>[0], word: string, unlocks: boolean, hidden: boolean) => {
        const words = [word, unlocks ? c.readyAfter : '', hidden ? c.hidden : ''].filter(Boolean).join(comma);
        into.append(mark(kind), el('span', 'ap-map-rel-title', title), el('span', 'ap-sr', `${comma}${words}`));
        if (unlocks) into.append(mark('ready'));
        into.title = `${title}${comma}${words}`;
        if (hidden) into.dataset.hidden = '';
      };
      for (const rid of rows) {
        const r = byId.get(rid)!, at = shownState(r, moment), unlocks = kindOf === 'downstream' && unlockIds.has(rid);
        const li = el('li'), btn = testid(el('button', 'ap-map-rel-item'), `map-relation-${rid}`);
        btn.type = 'button';
        if (unlocks) li.dataset.unlocks = '';
        chip(btn, r.title, at.kind, at.word, unlocks, !visible.has(rid));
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
        const li = testid(el('li'), 'map-external-stub'), box = el('span', 'ap-map-rel-item');
        li.dataset.depState = stub.status ?? 'unknown';
        const unlocks = kindOf === 'downstream' && unlockKeys.has(stub.key);
        if (unlocks) li.dataset.unlocks = '';
        chip(box, stub.key, stub.status ?? 'unknown', stub.status ? marks[stub.status] : unknownLabel, unlocks, false);
        li.append(box); ul.append(li);
      }
      sec.append(ul);
      return sec;
    };
    const upstream = layout ? edges.filter(([, b]) => b === id).map(([a]) => a) : [];
    // An unlocked task is always a direct dependent; the union only guards against losing one.
    const downstream = [...new Set([...(layout ? edges.filter(([a]) => a === id).map(([, b]) => b) : []), ...unlockIds])];
    const order = (ids: string[]) => layout ? [...layout.order.filter(n => ids.includes(n)), ...ids.filter(n => !layout.order.includes(n))] : ids;
    const prerequisites = relationList(c.prerequisites, order(upstream), 'map-prerequisites', 'upstream',
      externalPrereqs.filter(r => r.item === id).map(r => ({ key: externalKey(r.target), status: v.current && !moment ? r.observed?.status ?? null : null })));
    const dependents = relationList(c.dependents, order(downstream), 'map-dependents', 'downstream',
      externalDependents.filter(r => r.item === id).map(r => ({ key: externalKey(r.dependent), status: v.current && !moment ? r.observed?.status ?? null : null })));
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
    if (!moment && !assumed && previewAvailable && canAssumeCompletion(selected.status)) {
      button(inspector, 'map-preview-start', previewCopy.start, () => setAssumed([id], true), 'ghost').classList.add('ap-map-preview-start');
    }
  }
  return inspector;
}
