// Draws a plan's map: the state line, filters, task cards, arrows, the completion preview, the inspector and group
// context, all from one consistent picture. With an interaction binding it draws on the shared canvas; without one it
// stays the read-only, natively scrolled view, whose scroll position and pending focus it keeps.
import { canAssumeCompletion } from './completion-preview.ts';
import { appendCompletionResults } from './completion-view.ts';
import { button, el, testid } from './components.ts';
import { MAP_FRAME_PADDING, underCanvas, type MapCanvas } from './dependency-map-canvas.ts';
import { COPY, EN, mapCount, mapNumber, type Mark } from './dependency-map-copy.ts';
import { arrowCue, arrowCuesEligible, arrowFlowCount, arrowLayer, arrowPaths, mark, markOf, PAD, SVG } from './dependency-map-drawing.ts';
import { planInspector } from './dependency-map-inspector.ts';
import { readPlanMap, type DependencyMapViewInput, type MapMoment } from './dependency-map-reading.ts';
import { recovers } from './focus-handoff.ts';
import type { ItemView } from './model.ts';
import { partRecovery } from './notices.ts';

/** Only a current map is a recovery: while it updates, or once it is unavailable, there is nothing to announce. */
const MAP_RECOVERY = { ...partRecovery, waiting: (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="map-state"][data-state="loading"]'),
  heading: (root: HTMLElement) => root.querySelector('[data-testid="map-region"][data-current="true"]') ? partRecovery.heading!(root) : null };

/** One frame's plan drawing on its canvas. */
export function createPlanPaint(canvas: MapCanvas) {
  const { uid, useRegion, sizeCanvas, mapToolbar, bindCanvas, mapWorld, setMotion, bindCard, helpDisclosure, placePaint, placeEmpty, whenAttached, restoreCanvas } = canvas;
  // Native scroll position of the read-only canvas, kept across root replacement for the same plan only.
  let scroll = { key: '', left: 0, top: 0 };
  let focusCard: string | null = null;
  let observer: ResizeObserver | null = null, canvasWidth = 0;
  /** Stops watching the last paint's width. */
  function release() { observer?.disconnect(); observer = null; }
  /** Puts the last paint's cards and arrows at an earlier time, or back to now. */
  let patch: ((moment: MapMoment | null) => void) | null = null;
  function paint(host: HTMLElement, input: DependencyMapViewInput) {
    patch = null;
    const v = input, b = v.interaction ?? null;
    const language = v.language ?? 'en', c = COPY[language];
    const sentenceEnd = language === 'zh-CN' ? '。' : '.';
    const count = (n: number, kind: keyof typeof EN.counts) => mapCount(n, kind, language);
    const st = b?.state() ?? null;
    // Unavailable/not found never draw a diagram, even when the coordinator still holds an older
    // picture (e.g. replacement detail without usable identity): no stale map presented as Updating.
    const retainedUnavailable = !!v.picture && (v.state === 'unavailable' || v.state === 'not-found');
    const p = retainedUnavailable ? null : v.picture, layout = p ? v.layout : null;
    const region = testid(el('article', 'ap-map'), 'map-region');
    useRegion(region);
    region.setAttribute('role', 'region');
    if (st?.identity) region.dataset.mapIdentity = st.identity;
    region.dataset.frame = v.frame;
    region.setAttribute('aria-labelledby', `${uid}-title`);
    region.dataset.state = v.state; region.dataset.current = String(v.current);
    region.dataset.revision = String(p?.graph.revision ?? '');
    region.dataset.tasks = String(layout?.order.length ?? 0); region.dataset.edges = String(layout?.edges.length ?? 0);
    if (b) region.dataset.interactive = '';
    if (v.coarse) region.dataset.pointer = 'coarse';

    const listButton = (parent: Element) => button(parent, 'map-list', c.viewList, () => v.onList(v.selected), 'outline');
    const retryButton = (parent: Element) => recovers(button(parent, 'map-retry', c.retry, v.onRetry, 'outline'), MAP_RECOVERY);

    // ── No diagram: loading, unavailable, not found, failed. View as list always stays reachable.
    if (!p) {
      if (v.viewSwitch) region.append(v.viewSwitch);
      const head = el('header', 'ap-map-head');
      const top = el('div', 'ap-map-top');
      const titles = el('div', 'ap-map-titles');
      titles.append(el('p', 'ap-h', c.heading));
      const heading = el('h2', 'ap-plan-title', v.state === 'unavailable' ? c.unavailable : v.state === 'not-found' ? c.notFound : v.state === 'error' ? c.error : v.state === 'updating' ? c.updatingMap : c.loading);
      heading.id = `${uid}-title`;
      titles.append(heading);
      const actions = el('div', 'ap-map-actions');
      listButton(actions);
      top.append(titles, actions);
      head.append(top);
      region.append(head);
      const state = testid(el('div', 'ap-map-notice'), 'map-state');
      state.dataset.state = v.state;
      if (v.state === 'unavailable') {
        state.dataset.tone = 'neutral';
        state.append(el('p', '', retainedUnavailable
          ? c.inconsistent : c.unsupported));
      } else if (v.state === 'not-found') {
        state.dataset.tone = 'neutral';
        state.append(el('p', '', c.missing));
      } else if (v.state === 'error') {
        state.dataset.tone = 'warning';
        const row = el('div', 'ap-map-notice-row');
        row.append(el('p', '', c.failed));
        retryButton(row);
        state.append(row);
      } else {
        state.dataset.tone = 'quiet';
        const row = el('div', 'ap-map-notice-row');
        if (v.state === 'updating') {
          const text = el('p');
          text.append(el('strong', '', c.updating), c.changed);
          row.append(text);
          retryButton(row);
        } else row.append(el('p', '', c.waitingPicture));
        state.append(row);
      }
      region.append(state);
      placeEmpty(host, region);
      return;
    }

    // ── Picture facts (all from one consistent picture)
    const read = readPlanMap(v, p, layout);
    const {
      plan, byId, tasks, groups, needsYou, stateWord, facts, childProgress, guidance, groupPath, groupGone, visible,
      edges, shownEdges, hiddenTasks, hiddenEdges, inCount, outCount, hiddenRelCount, relations, reading, assumed,
      outcomes, newlyReady, remaining, previewCopy, exitPreview, setAssumed, externalPrereqs, externalDependents,
      hasExternal, incompleteLabel, anyRecorded, marks, groupOwned, unlocking, externalUnlocking, titleOf, attributionOf,
      selected, upstreamSet, downstreamSet, related, highlight,
    } = read;
    const stateCount = (status: ItemView['status']) => mapNumber(tasks.filter(i => i.status === status).length, language);
    region.removeAttribute('aria-labelledby');
    region.setAttribute('aria-label', `${plan.title}. ${count(tasks.length, 'task')}. ${c.stateCounts(stateCount('pending'), stateCount('working'), stateCount('blocked'), stateCount('done'), stateCount('skipped'))}`);
    if (highlight) region.dataset.highlight = 'true';
    const roving = b ? st!.roving && visible.has(st!.roving) ? st!.roving : layout?.order.find(id => visible.has(id)) ?? null : null;

    // ── State and dependency context; title/progress/counts belong to the shell.
    const head = el('header', 'ap-map-head');
    const heading = testid(el('h2', 'ap-plan-title', plan.title), 'map-title');
    heading.id = `${uid}-title`;
    // The shell already owns the title/progress/counts. Keep the literal title as a stable QA hook,
    // but not another visible or accessible heading.
    heading.hidden = true;
    head.append(heading);

    // State line: quiet when current; Updating/failed keep the last consistent picture, labelled.
    const state = testid(el('div', 'ap-map-notice'), 'map-state');
    state.dataset.state = v.state;
    const stateRow = el('div', 'ap-map-notice-row');
    if (v.current && v.state === 'ready') {
      state.dataset.tone = 'none';
      stateRow.append(el('p', 'ap-sr', c.showing(p.graph.revision)));
    } else if (v.state === 'error') {
      state.dataset.tone = 'warning';
      stateRow.append(el('p', '', c.latestFailed(p.graph.revision)));
      retryButton(stateRow);
    } else {
      state.dataset.tone = 'quiet';
      const text = el('p');
      text.append(el('strong', '', c.updating), c.retained(p.graph.revision));
      stateRow.append(text);
      retryButton(stateRow);
    }
    state.append(stateRow);

    // Recorded-information qualification and D5 statements.
    const context = testid(el('p', 'ap-map-context'), 'map-context');
    // A taskless plan keeps its explanation AND the dependency statement that is true for it: D5's exact
    // sentence when nothing records prerequisites; group-owned prerequisites get the task-to-task wording.
    if (!tasks.length) context.append(groups.length ? c.groupsOnly : c.noTasksYet);
    if (relations === null || relations?.coverage === 'partial') context.append(el('strong', '', incompleteLabel));
    else if (!anyRecorded) context.append(el('strong', '', c.noPrerequisites), tasks.length ? c.listOrder : '.');
    else if (!edges.length && !hasExternal) context.append(el('strong', '', c.noTaskPrerequisites), c.groupArrows);
    else context.hidden = true;
    head.append(state, context);
    head.hidden = v.current && v.state === 'ready' && context.hidden;
    region.append(head);

    // ── Controls: Show all / Unfinished (the list's pressed pair and predicate) and group subtree filter.
    const controls = el('div', 'ap-map-controls');
    controls.setAttribute('role', 'group');
    controls.setAttribute('aria-label', c.filters);
    const status = testid(el('div', 'ap-map-pair'), 'map-status');
    status.setAttribute('role', 'group');
    status.setAttribute('aria-label', c.showTasks);
    status.dataset.mode = v.status;
    for (const [value, label] of [['all', c.all], ['unfinished', c.unfinished]] as const) {
      const holder = button(status, `map-status-${value}`, label, () => { if (v.status !== value) v.onStatus(value); }, v.status === value ? 'outline' : 'ghost');
      holder.querySelector('button')?.setAttribute('aria-pressed', String(v.status === value));
    }
    const field = (label: string, control: HTMLSelectElement) => { const f = el('label', 'ap-map-field'); f.append(el('span', 'ap-map-field-label', label), control); return f; };
    const group = testid(el('select', 'ap-map-select'), 'map-group');
    const option = (value: string, label: string) => { const o = el('option', '', label); o.value = value; group.append(o); };
    option('*', c.allGroups); option('', c.noGroup);
    for (const g of groups) option(g.id, [...groupPath(g.id), g.title].join(' › '));
    if (groupGone) option(v.group!, c.groupGone);
    group.value = v.group ?? '*'; group.onchange = () => v.onGroup(group.value === '*' ? null : group.value);
    controls.append(status, field(c.group, group));
    const hidden = testid(el('p', 'ap-map-hidden'), 'map-hidden');
    Object.assign(hidden.dataset, { tasks: String(hiddenTasks), edges: String(hiddenEdges) });
    if (tasks.length) {
      hidden.textContent = hiddenTasks
        ? c.filtered(mapNumber(visible.size, language), count(tasks.length, 'task'), count(hiddenTasks, 'task'), hiddenEdges ? count(hiddenEdges, 'arrow') : '')
        : c.allShown(count(tasks.length, 'task'), edges.length ? count(edges.length, 'arrow') : '');
    }
    controls.append(hidden);
    const filtered = v.status !== 'all' || v.group !== null;
    if (filtered) {
      const line = testid(el('div', 'ap-map-filter-line'), 'map-filter-line');
      line.append(el('span', '', hidden.textContent ?? ''));
      button(line, 'map-filter-clear', c.clearFilters, () => {
        if (b) b.dispatch({ type: 'filters', status: 'all', group: null });
        else { v.onStatus('all'); v.onGroup(null); }
      }, 'ghost');
      region.append(line);
    }

    // ── Body: stage (toolbar + canvas) and inspector (beside on a wide board, stacked in the rail)
    const body = el('div', 'ap-map-body');
    const stage = el('div', 'ap-map-stage');
    const viewport = testid(el('div', 'ap-map-viewport'), 'map-viewport');
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', c.taskMap);
    const scrollKey = `${plan.key}`;
    const helpId = `${uid}-help`;
    let world: HTMLElement | null = null;
    let toolbar: HTMLElement | null = null;
    if (layout && b) {
      sizeCanvas(viewport, layout, v.frame, !!v.coarse);
      if (v.frame === 'board' && !v.coarse && layout.order.length) {
        const { height, rowGap } = layout.metrics;
        // Four full-size rows in the canvas, plus framing room and the two viewport borders.
        viewport.style.setProperty('--ap-map-plan-board-floor', `${4 * height + 3 * rowGap + MAP_FRAME_PADDING + 2}px`);
      }
    }
    if (b) {
      viewport.dataset.interactive = '';
      viewport.setAttribute('aria-describedby', helpId);
      if (st!.dragging !== null) viewport.dataset.dragging = '';
      const followLabel = { en: 'Follow work', ru: 'Следить за работой', 'zh-CN': '跟随工作' }[language];
      toolbar = mapToolbar({ fit: c.fit(count(visible.size, 'task'), visible.size === 1), viewSwitch: v.viewSwitch, follow: { label: followLabel, enabled: guidance } });
      stage.append(toolbar);

      bindCanvas(viewport, assumed ? () => { exitPreview(); return true; } : null);
    } else {
      if (scroll.key !== scrollKey) scroll = { key: scrollKey, left: 0, top: 0 };
      viewport.addEventListener('scroll', () => { scroll = { key: scrollKey, left: viewport.scrollLeft, top: viewport.scrollTop }; }, { passive: true });
    }

    if (layout) {
      const m = layout.metrics;
      const width = layout.width + PAD * 2, height = layout.height + PAD * 2;
      world = mapWorld(width, height);
      const svg = arrowLayer(width, height, uid);
      // Working beads that may move live in their own small decorative layer (same size, viewBox and
      // world transform), so a moving dash never invalidates the full arrow drawing. Off-chain beads
      // during a selection are stationary and stay with the static drawing.
      const flowLayer = document.createElementNS(SVG, 'svg');
      flowLayer.setAttribute('class', 'ap-map-edges ap-map-flows');
      for (const k of ['width', 'height', 'viewBox']) flowLayer.setAttribute(k, svg.getAttribute(k)!);
      flowLayer.setAttribute('aria-hidden', 'true'); flowLayer.setAttribute('focusable', 'false');
      const cues = !assumed && arrowCuesEligible(plan, v);
      const arrowPath = arrowPaths(layout, shownEdges);
      const onPath: SVGPathElement[] = [];
      const sel = selected?.id;
      const chainOf = (from: string, to: string) => !highlight || !sel ? null : (to === sel || upstreamSet?.has(to)) && upstreamSet?.has(from) ? 'upstream' as const : (from === sel || downstreamSet?.has(from)) && downstreamSet?.has(to) ? 'downstream' as const : null;
      const flows = cues ? arrowFlowCount(shownEdges, id => byId.get(id)?.status, id => visible.has(id), highlight && sel ? (a, z) => !!chainOf(a, z) : null) : 0;
      for (const [from, to] of shownEdges) {
        const d = arrowPath(from, to);
        const prereq = byId.get(from)?.status;
        const tone = prereq === 'done' || prereq === 'skipped' ? 'quiet' : 'open';
        const cue = cues ? arrowCue(prereq, byId.get(to)?.status) : null;
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('class', 'ap-map-edge');
        path.dataset.tone = tone;
        if (outcomes && (newlyReady.has(to) || outcomes.waiting.has(to))) {
          if (assumed?.has(from)) path.dataset.preview = 'assumed';
          else if (remaining.has(from) && prereq !== 'done') path.dataset.preview = 'remaining';
        }
        if (!assumed && prereq === 'skipped') path.dataset.skipped = 'true';
        if (cue) path.dataset.arrow = cue;
        path.setAttribute('data-from', from); path.setAttribute('data-to', to);
        path.setAttribute('d', d);
        // An edge lies on the selection's chain when both ends are in its upstream (or downstream) closure.
        const way = chainOf(from, to);
        if (way) path.dataset.path = way;
        path.setAttribute('marker-end', `url(#${uid}-arrow-${cue === 'blocked' ? way ? 'blocked-path' : 'blocked' : way ? 'path' : cue ?? tone})`);
        if (way) onPath.push(path); else svg.append(path);
        if (cue === 'working') {
          // Decorative beads over the canonical edge; never data-from/data-to, so counts stay single.
          const bead = document.createElementNS(SVG, 'path');
          bead.setAttribute('class', 'ap-map-bead');
          bead.setAttribute('d', d);
          bead.dataset.flowFrom = from; bead.dataset.flowTo = to;
          if (way) bead.dataset.chain = way;
          if (highlight && !way) svg.append(bead);
          else flowLayer.append(bead);
        }
      }
      svg.append(...onPath); // chain arrows paint above the rest
      world.append(svg);
      if (flowLayer.firstChild) world.append(flowLayer);
      region.dataset.flows = String(flows);
      // Motion needs this paint's affirmative permission and an interactive viewport (zoom bound).
      setMotion(v.motion === true && cues && b ? { arrows: edges.length, flows } : null);

      for (const id of layout.order) {
        if (!visible.has(id)) continue;
        const i = byId.get(id), slot = layout.positions.get(id);
        if (!i || !slot) continue;
        const fact = facts?.get(id), kind = markOf(i, fact, guidance), unlocks = [...unlocking(id), ...externalUnlocking(id)];
        const card = testid(el('button', 'ap-map-card'), `map-card-${id}`);
        card.type = 'button';
        Object.assign(card.dataset, { task: id, x: String(slot.x), y: String(slot.y), status: i.status, readiness: guidance ? fact?.group ?? '' : '', unlocks: unlocks.join(','), mark: kind });
        if (selected?.id === id) card.setAttribute('aria-current', 'true');
        const previewRole = assumed?.has(id) ? 'assumed' : newlyReady.has(id) ? 'ready'
          : remaining.has(id) ? 'remaining' : outcomes?.waiting.has(id) ? 'waiting' : null;
        if (previewRole) card.dataset.preview = previewRole;
        if (assumed && canAssumeCompletion(i.status)) card.setAttribute('aria-pressed', String(assumed.has(id)));
        const rel = highlight ? related(id) : null;
        if (rel) card.dataset.related = rel;
        if (b) card.tabIndex = id === roving ? 0 : -1;
        Object.assign(card.style, { left: `${slot.x + PAD}px`, top: `${slot.y + PAD}px`, width: `${m.width}px`, height: `${m.height}px` });
        const path = groupPath(id);
        const prereqs = (inCount.get(id) ?? 0) + externalPrereqs.filter(r => r.item === id).length;
        const dependents = (outCount.get(id) ?? 0) + externalDependents.filter(r => r.item === id).length;
        const hiddenRel = hiddenRelCount.get(id) ?? 0;
        const statusRow = el('span', 'ap-map-card-status');
        statusRow.append(mark(kind), el('span', 'ap-map-card-word', stateWord(i, kind)));
        const title = el('span', 'ap-map-card-title', i.title);
        // A proven running session gets one line without taking the title's second line.
        const who = attributionOf(id);
        card.dataset.attribution = who.kind;
        card.append(title, statusRow);
        const child = childProgress(id);
        const assigned = v.current ? v.assignmentLine?.(id) : null;
        const runMark = assigned ? null : who.live;
        if (runMark) card.dataset.live = runMark.kind;
        if (assigned || (runMark && who.session)) {
          card.dataset.who = '';
          const line = testid(el('span', 'ap-map-card-who'), `map-card-who-${id}`);
          line.dataset.attribution = who.kind;
          const text = el('span', 'ap-map-card-who-text');
          // Session activity: a small square (status marks are round) placed on the assigned SESSION's
          // name, never beside the task's status words. Inline in this fixed line, so it moves nothing
          // else; its words are in the card's name and the inspector.
          if (runMark && who.session) {
            const live = testid(el('span', 'ap-map-live-mark'), `map-card-live-${id}`);
            live.dataset.live = runMark.kind; live.setAttribute('aria-hidden', 'true');
            text.append(live);
          }
          text.append(assigned ?? who.session ?? '');
          line.append(text);
          card.append(line);
        }
        if (child) card.append(testid(el('span', 'ap-map-card-child', `${child.label}: ${child.value}`), `map-child-plan-${id}`));
        // Use the spare metadata line for an unambiguous local prerequisite on a phone.
        // Assigned work, live sessions and child-plan progress retain their existing space.
        const dependency = i.dependencies?.[0];
        const namedPrerequisite = v.coarse && guidance && (i.status === 'working' || needsYou(i))
          && !assigned && !runMark && !child && prereqs === 1 && dependency && visible.has(dependency)
          ? titleOf(dependency) : null;
        if (namedPrerequisite) card.append(el('span', 'ap-map-card-prerequisite', `← ${namedPrerequisite}`));
        // Native focus speaks the card name and description without a live-region message.
        // Unlock guidance disappears while the picture is Updating; keep it out of the name
        // so that an unchanged focused task isn't read again as the guidance drops and returns.
        const name = [
          i.title, stateWord(i, kind), previewRole && previewCopy[previewRole], child && `${child.label}: ${child.value}`, assigned ?? (runMark ? who.session ?? '' : ''), runMark ? c.sessionOnly(runMark.text) : '',
          path.length ? c.groupPath(path.join(' › ')) : '',
          c.direct(count(prereqs, 'prerequisite'), count(dependents, 'dependent')),
          namedPrerequisite && `${c.prerequisites}: ${namedPrerequisite}`,
          hiddenRel ? c.hiddenRelated(count(hiddenRel, 'related')) : '',
        ].filter(Boolean).join(language === 'zh-CN' ? '。' : '. ');
        card.setAttribute('aria-label', rel ? c.relative(name, rel === 'upstream' ? c.upstream : c.downstream) : name);
        if (unlocks.length) card.setAttribute('aria-description', `${c.unlocksFor(count(unlocks.length, 'task'))}${sentenceEnd}`);
        bindCard(card, id, name, () => {
          if (assumed && canAssumeCompletion(i.status)) {
            const next = new Set(reading?.current()?.preview?.selected);
            if (next.has(id)) next.delete(id); else next.add(id);
            setAssumed([...next]);
          }
          if (b) b.dispatch({ type: 'select', id }); else v.onSelect(id);
        });
        world.append(card);
        // Chain tag: a label on the card's top edge, outside its clipped content, so it never competes
        // with status words or chips. Decorative: the card's name carries the same words.
        if (rel || previewRole) {
          const tag = el('span', 'ap-map-card-rel', previewRole ? previewCopy[previewRole] : rel === 'upstream' ? c.upstream : c.downstream);
          if (rel) tag.dataset.related = rel;
          if (previewRole) tag.dataset.preview = previewRole;
          tag.setAttribute('aria-hidden', 'true');
          Object.assign(tag.style, { left: `${slot.x + PAD + m.width - 10}px`, top: `${slot.y + PAD - 8}px` });
          world.append(tag);
        }
      }
      if (!tasks.length || !visible.size) {
        const empty = testid(el('div', 'ap-map-empty'), 'map-empty');
        if (!tasks.length) {
          empty.append(el('p', '', c.noCards));
          // One named focus target for an empty canvas.
          if (b) { viewport.tabIndex = 0; viewport.dataset.mapEmptyTarget = ''; viewport.setAttribute('aria-label', c.emptyMap); }
        } else {
          empty.append(el('p', '', groupGone ? c.gone : c.noMatches));
          const clear = el('div', 'ap-map-actions');
          const holder = button(clear, 'map-clear-filters', c.showAll, () => { if (b) b.dispatch({ type: 'filters', status: 'all', group: null }); else { if (v.status !== 'all') v.onStatus('all'); if (v.group !== null) v.onGroup(null); } }, 'outline');
          holder.querySelector('button')?.setAttribute('data-map-empty-target', '');
          empty.append(clear);
        }
        viewport.append(empty);
      }
      // Interactive canvas: the world is transformed, so the edge fade's mask lives on this untransformed layer
      // inside the viewport, never on the viewport itself (its border and corners stay crisp).
      if (b) { const layer = el('div', 'ap-map-layer'); layer.append(world); viewport.append(layer); } else viewport.append(world);
    }
    if (assumed) {
      const bar = testid(el('div', 'ap-map-preview-bar'), 'map-preview');
      bar.append(el('span', 'ap-note', previewCopy.guide));
      button(bar, 'map-preview-exit', previewCopy.exit, exitPreview, 'ghost');
      stage.append(bar);
    }
    stage.append(viewport);
    if (assumed && outcomes) {
      const details = testid(el('details', 'ap-map-preview-results'), 'map-preview-results');
      const summary = el('summary', '', previewCopy.results);
      details.append(summary, el('p', 'ap-note', [previewCopy.assumed, ...[...assumed].map(titleOf)].join(' · ')));
      appendCompletionResults(details, outcomes, titleOf, language);
      stage.append(details);
    }
    body.append(stage);

    const inspector = planInspector(canvas, read, id => { focusCard = id; });
    const under = underCanvas(v.strip, inspector);
    if (under) body.append(under);
    region.append(body);

    const { help, summary: summaryHelp, body: helpBody } = helpDisclosure(c.helpTitle, st?.identity ?? plan.key);
    if (filtered) summaryHelp.dataset.filtered = '';
    if (b) {
      helpBody.append(el('p', 'ap-map-keys', assumed ? previewCopy.keys : c.keys));
      if (v.coarse) helpBody.append(testid(el('p', '', c.touchHelp), 'map-touch-help'));
    }
    helpBody.append(controls, el('p', '', c.arrows));
    helpBody.append(testid(el('p', '', assumed ? previewCopy.arrows : c.arrowKey), 'map-arrow-key'));
    if (toolbar) toolbar.append(help); else region.prepend(help);
    if (b) { const description = el('p', 'ap-sr', c.mapDescription); description.id = helpId; region.append(description); }

    // ── Group context: legal group-owned prerequisites stay inspectable without becoming arrows.
    if (groupOwned.length || (!tasks.length && groups.length)) {
      const details = testid(el('details', 'ap-map-groups'), 'map-group-context');
      if (!tasks.length || !edges.length) details.open = true;
      details.append(el('summary', '', `${c.groupContext} (${mapNumber(groups.length, language)})`));
      const ul = el('ul', 'ap-map-group-list');
      for (const g of groups) {
        const li = el('li');
        li.append(el('span', 'ap-map-group-name', [...groupPath(g.id), g.title].join(' › ')));
        const deps = g.dependencies ?? [];
        li.append(el('span', 'ap-note', deps.length ? c.groupDeps(deps.map(titleOf).join('; ')) : c.noGroupDeps));
        ul.append(li);
      }
      details.append(ul, el('p', 'ap-note', c.groupMetadata));
      region.append(details);
    }

    // The live words and marks of every card and arrow, so an earlier time can be undone without a paint.
    if (world) {
      const cards = [...world.querySelectorAll<HTMLElement>('.ap-map-card')].map(node => {
        const row = node.querySelector<HTMLElement>('.ap-map-card-status')!;
        return { node, id: node.dataset.task!, row, live: { mark: node.dataset.mark!, row: [...row.childNodes], label: node.getAttribute('aria-label')! } };
      });
      const arrows = [...world.querySelectorAll<SVGPathElement>('.ap-map-edge')].map(node => ({ node, tone: node.dataset.tone!, arrow: node.dataset.arrow, marker: node.getAttribute('marker-end')! }));
      patch = moment => {
        region.toggleAttribute('data-moment', !!moment);
        if (moment) canvas.revokeMotion();
        for (const { node, id, row, live } of cards) {
          const status = moment?.statusOf(id);
          node.toggleAttribute('data-absent', !!moment && !status);
          const next = moment ? status ?? 'pending' : live.mark;
          if (node.dataset.mark === next && (moment ? node.dataset.at === (status ?? '') : node.dataset.at === undefined)) continue;
          node.dataset.mark = next;
          if (!moment) { delete node.dataset.at; row.replaceChildren(...live.row); node.setAttribute('aria-label', live.label); continue; }
          node.dataset.at = status ?? '';
          const word = status ? marks[status] : '';
          row.replaceChildren(mark(next as Mark), el('span', 'ap-map-card-word', word));
          node.setAttribute('aria-label', [titleOf(id), word, moment.label].filter(Boolean).join(sentenceEnd === '。' ? '。' : '. '));
        }
        for (const { node, tone, arrow, marker } of arrows) {
          if (!moment) { node.dataset.tone = tone; if (arrow) node.dataset.arrow = arrow; node.setAttribute('marker-end', marker); continue; }
          const from = moment.statusOf(node.dataset.from!), next = from === 'done' || from === 'skipped' ? 'quiet' : 'open';
          node.dataset.tone = next; delete node.dataset.arrow;
          node.setAttribute('marker-end', `url(#${uid}-arrow-${node.dataset.path ? 'path' : next})`);
        }
      };
      if (v.moment) patch(v.moment);
    }

    const before = placePaint(host, region, viewport, world, scrollKey, layout, [...visible].map(id => layout?.positions.get(id)));
    whenAttached(viewport, () => {
      if (b) { restoreCanvas(viewport, b, before, v.frame); return; }
      if (scroll.left || scroll.top) { viewport.scrollLeft = scroll.left; viewport.scrollTop = scroll.top; }
      if (focusCard) {
        const target = viewport.querySelector<HTMLElement>(`[data-task="${CSS.escape(focusCard)}"]`);
        focusCard = null;
        if (target) { target.focus({ preventScroll: true }); target.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      }
    });
    if (v.onCanvasWidth && typeof ResizeObserver === 'function') {
      const report = v.onCanvasWidth;
      observer = new ResizeObserver(() => {
        const width = Math.floor(viewport.clientWidth - PAD * 2);
        if (width > 0 && width !== canvasWidth) { canvasWidth = width; report(width); }
      });
      observer.observe(viewport);
    }
  }
  return { paint, release, showMoment: (moment: MapMoment | null) => { if (!patch) return false; patch(moment); return true; } };
}
