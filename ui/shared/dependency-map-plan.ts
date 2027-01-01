// Draws a plan's map: the state line, filters, task cards, arrows, the completion preview, the inspector and group
// context, all from one consistent picture. With an interaction binding it draws on the shared canvas; without one it
// stays the read-only, natively scrolled view, whose scroll position and pending focus it keeps.
import type { InterfaceLanguage } from './i18n.ts';
import { canAssumeCompletion } from './completion-preview.ts';
import { appendCompletionResults } from './completion-view.ts';
import { button, el, testid } from './components.ts';
import { underCanvas, type MapCanvas } from './dependency-map-canvas.ts';
import { COPY, EN, mapCount, mapNumber, SHORT_TEXT } from './dependency-map-copy.ts';
import { MAP_MOTION_LIMITS, arrowCue, arrowCuesEligible, arrowFlowCount, arrowLayer, arrowPaths, KEY_ORDER, mapKey, mark, PAD, SVG, whoBadge, type ArrowCue } from './dependency-map-drawing.ts';
import { arrowsAmong, isSettled } from './dependency-map-layout.ts';
import { planInspector } from './dependency-map-inspector.ts';
import { readPlanMap, type DependencyMapViewInput, type MapMoment } from './dependency-map-reading.ts';
import { recovers } from './focus-handoff.ts';
import type { ItemView } from './model.ts';
import { partRecovery } from './notices.ts';

/** Only a current map is a recovery: while it updates, or once it is unavailable, there is nothing to announce. */
const MAP_RECOVERY = { ...partRecovery, waiting: (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="map-state"][data-state="loading"]'),
  heading: (root: HTMLElement) => root.querySelector('[data-testid="map-region"][data-current="true"]') ? partRecovery.heading!(root) : null };

/** A card's line has no room for a badge and how many tasks it waits for: the details say the number. */
const besideBadge = (kind: string, short: string, badge: boolean, language: InterfaceLanguage) => badge && kind === 'waiting' ? SHORT_TEXT[language].waiting : short;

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
  let patch: ((moment: MapMoment | null, moving: boolean) => void) | null = null;
  const arrowHead = (cue: ArrowCue, tone: string, onChain: boolean) => `url(#${uid}-arrow-${cue === 'blocked' ? onChain ? 'blocked-path' : 'blocked' : onChain ? 'path' : cue ?? tone})`;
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
    if (layout?.compact) region.dataset.compact = '';
    region.dataset.tasks = String(layout?.order.length ?? 0); region.dataset.edges = String(layout?.edges.length ?? 0);
    if (b) region.dataset.interactive = '';
    if (v.coarse) region.dataset.pointer = 'coarse';
    if (v.awaits) region.dataset.awaits = '';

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
      plan, byId, tasks, groups, needsYou, stateWord, facts, childProgress, guidance, groupPath, groupGone, visible, whoOf, shownState, shownFacts,
      edges, shownEdges, arrowsOf, hiddenTasks, hiddenEdges, inCount, outCount, hiddenRelCount, relations, reading, assumed,
      outcomes, newlyReady, remaining, previewCopy, exitPreview, setAssumed, externalPrereqs, externalDependents,
      hasExternal, incompleteLabel, anyRecorded, groupOwned, unlocking, externalUnlocking, titleOf, attributionOf,
      selected, upstreamSet, downstreamSet, related, highlight,
    } = read;
    /** What the region says it holds, now or in one report. */
    const regionLabel = (statuses: readonly ItemView['status'][]) => {
      const n = (status: ItemView['status']) => mapNumber(statuses.filter(s => s === status).length, language);
      return `${plan.title}. ${count(statuses.length, 'task')}. ${c.stateCounts(n('pending'), n('working'), n('blocked'), n('done'), n('skipped'))}`;
    }, labelNow = regionLabel(tasks.map(i => i.status));
    region.removeAttribute('aria-labelledby');
    region.setAttribute('aria-label', labelNow);
    if (highlight) region.dataset.highlight = 'true';
    /** A name with the side of the selected task it is on. */
    const inChain = (name: string, side: string | null | undefined) => side ? c.relative(name, side === 'upstream' ? c.upstream : c.downstream) : name;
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
      // Every report brings this for a moment, so it lies on the canvas's edge and moves nothing. The rest of it is in the tooltip and for screen readers.
      if (layout) state.dataset.floating = '';
      const text = el('p'), short = el('span', '', ` ${c.showing(p.graph.revision)}`);
      short.setAttribute('aria-hidden', 'true');
      text.title = c.retained(p.graph.revision).trim();
      text.append(el('strong', '', c.updating), short, el('span', 'ap-sr', c.retained(p.graph.revision)));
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
    const floating = 'floating' in state.dataset;
    if (!floating) head.append(state);
    head.append(context);
    head.hidden = (floating || v.current && v.state === 'ready') && context.hidden;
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
        : c.allShown(count(tasks.length, 'task'), shownEdges.length ? count(shownEdges.length, 'arrow') : '');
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

    const { help, summary: summaryHelp, body: helpBody } = helpDisclosure(c.helpTitle, st?.identity ?? plan.key);
    // ── Body: the stage (toolbar and canvas), then the row under it with the strip and the details.
    const body = el('div', 'ap-map-body');
    const stage = el('div', 'ap-map-stage');
    if (floating) stage.append(state);
    const viewport = testid(el('div', 'ap-map-viewport'), 'map-viewport');
    viewport.setAttribute('role', 'region');
    viewport.setAttribute('aria-label', c.taskMap);
    const scrollKey = `${plan.key}`;
    const helpId = `${uid}-help`;
    let world: HTMLElement | null = null;
    /** What may move on this paint, or null: nothing. */
    let motion: Parameters<typeof setMotion>[0] = null;
    let toolbar: HTMLElement | null = null;
    if (layout && b) sizeCanvas(viewport, layout, v.frame, !!v.coarse);
    if (b) {
      viewport.dataset.interactive = '';
      viewport.setAttribute('aria-describedby', helpId);
      if (st!.dragging !== null) viewport.dataset.dragging = '';
      const followLabel = { en: 'Follow work', ru: 'Следить за работой', 'zh-CN': '跟随工作' }[language];
      toolbar = mapToolbar({ fit: c.fit(count(visible.size, 'task'), visible.size === 1), viewSwitch: v.viewSwitch, follow: { label: followLabel, enabled: guidance }, help });
      stage.append(toolbar);

      bindCanvas(viewport, assumed ? () => { exitPreview(); return true; } : null);
    } else {
      if (scroll.key !== scrollKey) scroll = { key: scrollKey, left: 0, top: 0 };
      viewport.addEventListener('scroll', () => { scroll = { key: scrollKey, left: viewport.scrollLeft, top: viewport.scrollTop }; }, { passive: true });
    }

    const sel = selected?.id;
    const chainOf = (from: string, to: string) => !highlight || !sel ? null : (to === sel || upstreamSet?.has(to)) && upstreamSet?.has(from) ? 'upstream' as const : (from === sel || downstreamSet?.has(from)) && downstreamSet?.has(to) ? 'downstream' as const : null;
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
      const drawnEdges = v.outline ? [] : shownEdges;
      const arrowPath = arrowPaths(layout, drawnEdges);
      const onPath: SVGPathElement[] = [];
      const flows = cues ? arrowFlowCount(shownEdges, id => byId.get(id)?.status, id => visible.has(id), highlight && sel ? (a, z) => !!chainOf(a, z) : null) : 0;
      for (const [from, to] of drawnEdges) {
        const d = arrowPath(from, to);
        const prereq = byId.get(from)?.status;
        const tone = prereq === 'done' ? 'quiet' : 'open';
        const cue = cues ? arrowCue(prereq, byId.get(to)?.status) : null;
        const path = document.createElementNS(SVG, 'path');
        path.setAttribute('class', 'ap-map-edge');
        path.dataset.tone = tone;
        if (outcomes && (newlyReady.has(to) || outcomes.waiting.has(to) || remaining.has(to))) {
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
        path.setAttribute('marker-end', arrowHead(cue, tone, !!way));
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
      // The turning rings count like the arrows; off a selected chain they stand still.
      const working = [...visible].filter(id => byId.get(id)?.status === 'working' && (!highlight || id === selected?.id || related(id))).length;
      motion = v.motion === true && cues && b ? { arrows: arrowsOf(null).length, flows: Math.max(flows, working) } : null;
      setMotion(motion);

      for (const id of v.outline ? [] : layout.order) {
        if (!visible.has(id)) continue;
        const i = byId.get(id), slot = layout.positions.get(id);
        if (!i || !slot) continue;
        const fact = facts?.get(id), state = shownState(i, null), { kind } = state, unlocks = [...unlocking(id), ...externalUnlocking(id)];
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
        // The mark and the title, then one line: who and how long, or the state's word.
        const who = whoOf(id), child = childProgress(id), foot = el('span', 'ap-map-card-status');
        card.dataset.attribution = attributionOf(id).kind;
        if (who?.live) card.dataset.live = who.live.kind;
        const badge = who && testid(whoBadge(who.name), `map-card-who-${id}`);
        if (badge && who.live) {
          // Session activity: a small square (status marks are round) on the SESSION's badge, never beside the
          // task's own mark. Its words are in the card's name and the details.
          const live = testid(el('span', 'ap-map-live-mark'), `map-card-live-${id}`);
          live.dataset.live = who.live.kind; badge.append(live);
        }
        if (badge) { badge.title = who.text; card.dataset.who = ''; }
        const time = state.needs || i.status === 'blocked' ? null : v.time?.(id) ?? null;
        if (time) { time.classList.add('ap-map-card-time'); time.dataset.testid = `map-card-time-${id}`; }
        const word = el('span', 'ap-map-card-word', besideBadge(kind, state.short, !!badge, language));
        if (badge) foot.dataset.who = '';
        if (word.textContent !== state.word) word.title = state.word;
        // Someone else's turn reads first; otherwise who does it does.
        foot.append(...(state.needs || i.status === 'blocked' || !badge ? [time ?? word, badge] : [badge, time ?? word]).filter(part => part !== null));
        if (child) {
          const line = testid(el('span', 'ap-map-card-child'), `map-child-plan-${id}`);
          line.append(el('span', 'ap-sr', `${child.label}: `), child.value);
          line.title = `${child.label}: ${child.value}`;
          foot.append(line);
        }
        const title = el('span', 'ap-map-card-title', i.title);
        title.title = i.title; // three lines at most: the whole title on hover, and always in the card's name
        card.append(mark(kind), title, foot);
        // Native focus speaks the card name and description without a live-region message.
        // Unlock guidance disappears while the picture is Updating; keep it out of the name
        // so that an unchanged focused task isn't read again as the guidance drops and returns.
        const name = [
          i.title, state.word, previewRole && previewCopy[previewRole], child && `${child.label}: ${child.value}`, who?.text, who?.live ? c.sessionOnly(who.live.text) : '',
          path.length ? c.groupPath(path.join(' › ')) : '',
          c.direct(count(prereqs, 'prerequisite'), count(dependents, 'dependent')),
          hiddenRel ? c.hiddenRelated(count(hiddenRel, 'related')) : '',
        ].filter(Boolean).join(language === 'zh-CN' ? '。' : '. ');
        card.setAttribute('aria-label', inChain(name, rel));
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
        // A completion preview's role: a label on the card's top edge, outside its clipped content. Decorative: the
        // card's name carries the same words.
        if (previewRole) {
          const tag = el('span', 'ap-map-card-rel', previewCopy[previewRole]);
          tag.dataset.preview = previewRole;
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

    const details = (moment: MapMoment | null) => planInspector(canvas, read, id => { focusCard = id; }, moment);
    let inspector = details(v.moment ?? null);
    const under = underCanvas(v.strip, inspector);
    if (under) body.append(under);
    region.append(body);

    if (filtered) summaryHelp.dataset.filtered = '';
    if (b) {
      helpBody.append(el('p', 'ap-map-keys', assumed ? previewCopy.keys : c.keys));
      if (v.coarse) helpBody.append(testid(el('p', '', c.touchHelp), 'map-touch-help'));
    }
    helpBody.append(controls, el('p', '', c.arrows));
    helpBody.append(testid(el('p', '', assumed ? previewCopy.arrows : c.arrowKey), 'map-arrow-key'));
    if (!toolbar) region.prepend(help);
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
        const parts = [...node.childNodes];
        return { node, item: byId.get(node.dataset.task!)!, parts, live: { mark: node.dataset.mark!, label: node.getAttribute('aria-label')!, description: node.getAttribute('aria-description') } };
      });
      const arrows = [...world.querySelectorAll<SVGPathElement>('.ap-map-edge')].map(node => ({ node, tone: node.dataset.tone!, arrow: node.dataset.arrow, skipped: 'skipped' in node.dataset, marker: node.getAttribute('marker-end')! }));
      const key = (kinds: Iterable<string>) => { const shown = new Set(kinds); toolbar?.querySelector('.ap-map-key')?.replaceWith(mapKey(KEY_ORDER.flatMap(kind => kind !== 'unknown' && shown.has(kind) ? [[kind, kind === 'blocked' && asking ? SHORT_TEXT[language].needsYou : SHORT_TEXT[language][kind]] as const] : []))); };
      const blocked = tasks.filter(i => i.status === 'blocked'), askingNow = blocked.length > 0 && blocked.every(i => needsYou(i));
      let asking = askingNow;
      const live = new Set(cards.map(card => card.live.mark));
      key(live);
      let keyed = `${[...live].sort()} ${asking}`, detailed = '';
      /** The selected task and its direct links: what the details say about a time. */
      const near = selected ? [selected.id, ...edges.flatMap(([from, to]) => from === selected.id ? [to] : to === selected.id ? [from] : [])] : [];
      /** One ring on each card that changed and one light along the arrows a finished task opens. A second change starts them again. */
      const point = (changed: MapMoment['changed'], moment: MapMoment | null) => {
        if (!moment || changed) for (const light of world!.querySelectorAll('.ap-map-light')) light.remove();
        if (!moment) for (const { node } of cards) delete node.dataset.changed;
        if (!changed || changed.ids.length > MAP_MOTION_LIMITS.flows) return;
        const ids = new Set(changed.ids), done = new Set(changed.done);
        for (const { node, item } of cards) if (ids.has(item.id)) node.dataset.changed = node.dataset.changed === '1' ? '2' : '1';
        const opened = [...arrows, ...early].filter(({ node }) => done.has(node.dataset.from!) && !moment?.rewired(node.dataset.to!) && !['done', 'skipped', undefined].includes(moment?.statusOf(node.dataset.to!)));
        if (opened.length <= MAP_MOTION_LIMITS.flows) for (const { node } of opened) {
          const light = document.createElementNS(SVG, 'path');
          light.setAttribute('class', 'ap-map-light'); light.setAttribute('d', node.getAttribute('d')!); light.setAttribute('pathLength', '100');
          light.addEventListener('animationend', () => light.remove());
          node.parentNode!.append(light);
        }
      };
      /** An arrow is no older than the two tasks it joins, and not proven where the later one had other prerequisites. */
      const unproven = (moment: MapMoment, from: string, to: string) => !moment.statusOf(from) || !moment.statusOf(to) || moment.rewired(to);
      /** The arrows that only an earlier moment needs: then a task in between was finished first, or had other prerequisites. */
      let early: typeof arrows = [], drawnEarly = '';
      const drawEarly = (moment: MapMoment | null) => {
        const then = (id: string) => moment!.statusOf(id), just = new Set(moment?.changed?.done), now = new Set(shownEdges);
        const among = (still?: ReadonlySet<string>) => arrowsAmong(layout!, visible, id => isSettled(then(id)) && !still?.has(id), id => then(id) === 'done' && !still?.has(id), ([from, to]) => unproven(moment!, from, to));
        // The arrows of the moment, and those that what is finished with it had until then, for the light that runs along them.
        const due = !moment || !layout || v.outline ? [] : [...new Set([...among(), ...(just.size ? among(just).filter(([from]) => just.has(from)) : [])])].filter(link => !now.has(link) && !unproven(moment, ...link));
        const key = JSON.stringify(due);
        if (key === drawnEarly) return;
        drawnEarly = key;
        for (const { node } of early) node.remove();
        const path = due.length ? arrowPaths(layout!, [...shownEdges, ...due]) : null, layer = world!.querySelector('.ap-map-edges')!;
        early = due.map(([from, to]) => {
          const node = document.createElementNS(SVG, 'path'), way = chainOf(from, to);
          node.setAttribute('class', 'ap-map-edge'); node.setAttribute('data-from', from); node.setAttribute('data-to', to); node.setAttribute('d', path!(from, to));
          if (way) node.dataset.path = way;
          layer.append(node);
          return { node, tone: 'open', arrow: undefined, skipped: false, marker: '' };
        });
      };
      patch = (moment, moving) => {
        drawEarly(moment);
        region.toggleAttribute('data-moment', !!moment);
        region.setAttribute('aria-label', moment ? `${regionLabel(tasks.flatMap(i => moment.statusOf(i.id) ?? []))}. ${moment.label}` : labelNow);
        if (moment) canvas.revokeMotion(); else if (moving) setMotion(motion);
        // A card that had focus across the paint is the one of the paint before (preserveMapFocus).
        if (world!.isConnected) for (const card of cards) if (!card.node.isConnected) card.node = world!.querySelector<HTMLElement>(`.ap-map-card[data-task="${CSS.escape(card.item.id)}"]`) ?? card.node;
        for (const { node, item, parts, live } of cards) {
          const state = moment && shownState(item, moment), facts = moment && shownFacts(item.id, moment), at = state ? [state.kind, state.short, facts!.who?.name, facts!.time].join() : undefined;
          node.toggleAttribute('data-absent', !!moment && !moment.statusOf(item.id));
          // Its name says the time also where its state is the same as at another time. What it unlocks is only known about now.
          node.setAttribute('aria-label', state ? inChain([item.title, state.word, facts!.who?.text, moment!.label].filter(Boolean).join(language === 'zh-CN' ? '。' : '. '), node.dataset.related) : live.label);
          if (!state && live.description) node.setAttribute('aria-description', live.description); else node.removeAttribute('aria-description');
          if (node.dataset.at === at) continue;
          if (!state) { delete node.dataset.at; node.dataset.mark = live.mark; node.replaceChildren(...parts); continue; }
          node.dataset.at = at; node.dataset.mark = state.kind;
          const foot = el('span', 'ap-map-card-status');
          // The same line as now: whose turn it is first, then who and how long.
          const { who, time } = facts!, badge = who && whoBadge(who.name), says = el('span', time && state.kind !== 'blocked' ? 'ap-map-card-time' : 'ap-map-card-word', state.kind !== 'blocked' && time || besideBadge(state.kind, state.short, !!who, language));
          if (badge) { badge.title = who.text; foot.dataset.who = ''; }
          foot.append(...(state.kind === 'blocked' || !badge ? [says, badge] : [badge, says]).filter(part => part !== null));
          node.replaceChildren(mark(state.kind), parts[1]!, foot);
        }
        for (const { node, tone, arrow, skipped, marker } of [...arrows, ...early]) {
          const from = moment?.statusOf(node.dataset.from!), to = moment?.statusOf(node.dataset.to!), cue = moment ? arrowCue(from, to) : arrow;
          node.toggleAttribute('data-absent', !!moment && unproven(moment, node.dataset.from!, node.dataset.to!));
          node.dataset.tone = moment ? from === 'done' ? 'quiet' : 'open' : tone;
          if (cue) node.dataset.arrow = cue; else delete node.dataset.arrow;
          if (moment ? from === 'skipped' : skipped) node.dataset.skipped = 'true'; else delete node.dataset.skipped;
          node.setAttribute('marker-end', moment ? arrowHead(cue as ArrowCue, node.dataset.tone, !!node.dataset.path) : marker);
        }
        point(moment?.changed, moment);
        asking = moment ? tasks.every(i => moment.statusOf(i.id) !== 'blocked' || shownState(i, moment).needs) : askingNow;
        const kinds = [...new Set(cards.filter(card => !card.node.hasAttribute('data-absent')).map(card => card.node.dataset.mark!))].sort(), now = `${kinds} ${asking}`;
        if (now !== keyed) { keyed = now; key(kinds); }
        const said = moment ? near.map(id => `${moment.statusOf(id) ?? '-'} ${moment.rewired(id)} ${id === selected!.id ? JSON.stringify(moment.task?.(id) ?? null) : ''}`).join() : '';
        if (selected && said !== detailed) {
          detailed = said;
          // The details follow; a control in them that has focus keeps it.
          const held = inspector.contains(document.activeElement) ? document.activeElement!.closest<HTMLElement>('[data-testid]')?.dataset.testid : null, top = inspector.scrollTop;
          const next = details(moment);
          inspector.replaceWith(next); inspector = next; next.scrollTop = top;
          if (held) (next.dataset.testid === held ? next : next.querySelector<HTMLElement>(`[data-testid="${CSS.escape(held)}"]`) ?? next).focus({ preventScroll: true });
        }
      };
      if (v.moment) patch(v.moment, false);
    }

    const before = placePaint(host, region, viewport, world, scrollKey, layout, [...visible].map(id => layout?.positions.get(id)));
    whenAttached(viewport, () => {
      if (b) { restoreCanvas(viewport, b, before); return; }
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
  return { paint, release, /** `moving`: motion is still permitted, so what moved before an earlier time moves again at now. */
    showMoment: (moment: MapMoment | null, moving: boolean) => { if (!patch) return false; patch(moment, moving); return true; } };
}
