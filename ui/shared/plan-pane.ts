// One plan's reading below its heading: the view switch and the Map, List, Document or History it chose.
// The rail and the board draw it with this one builder; what each does differently is an option.
import type { ViewContext } from './view-context.ts';
import type { Census } from './census.ts';
import type { RunRequest } from '../../shared/subagent-runs.ts';
import type { RunsPanel } from './runs.ts';
import { el, testid } from './components.ts';
import type { DetailView } from './default-view.ts';
import type { MapFrame } from './dependency-map-frame.ts';
import { documentBlock, documentView } from './document-view.ts';
import { historyMapReading, type HistoryMapLink } from './history-map-reading.ts';
import type { PlanView } from './model.ts';
import { nowNext } from './next-cards.ts';
import { planDetail } from './plan-detail.ts';
import { listFilterFor } from './plan-header.ts';
import { updatesBlock, moreHistory } from './history-updates.ts';
import type { ProgressShell } from './progress-shell.ts';
import { revisionHistory } from './revision-history-reading.ts';
import { taskHistoryReading } from './task-history-reading.ts';
import { recordedLabel } from './components.ts';
import { revealCurrentTask } from './task-rows.ts';
import { timelineMoments } from './timeline-model.ts';
import { planTimeline } from './timeline-reading.ts';
import { timelineBlock } from './timeline-view.ts';

export interface PlanPane<U> {
  view: DetailView;
  /** Records the reader's choice of a view and shows it. */
  choose: (view: DetailView) => void;
  /** This frame's default view is still undecided, so no complete rows are painted yet. */
  pending: boolean;
  shell: ProgressShell;
  map: MapFrame<U>;
  /** The Map view is the one painted now. The rail has no Map without a selected session. */
  mapShown: boolean;
  /** The task whose answer box is open in Needs you (`rowKey`), or null: the map shows no second one. */
  answering?: () => string | null;
  /** The rail has no view switch without a selected session. */
  switchable: boolean;
  scope: string;
  /** The one run visit the map's cards share with this surface's sub-agents. */
  runs: { request: RunRequest; panel: RunsPanel | null } | null;
  census: () => Census;
  /** The session whose own tasks the list marks. */
  compareSession: string | null;
  /** Board only: the comparison with an earlier capture, under the document. */
  comparison?: () => HTMLElement | null | undefined;
  /** Board only: History is an article of its own that opens with the change digest and closed-plan insights. */
  historyLead?: (article: HTMLElement, link: HistoryMapLink) => void;
  /** Board only: the sub-agents line under every view. The rail has it in its footer bar. */
  roster?: () => HTMLElement | null;
  /** Board only: OpenChamber's workflow runs, after the sub-agents they link to. */
  workflows?: (roster: HTMLElement | null) => HTMLElement | null;
}

export function planPane<U>(host: HTMLElement, vc: ViewContext<U>, plan: PlanView, pane: PlanPane<U>) {
  const { env } = vc, { view, choose, pending, shell, map, mapShown } = pane;
  host.dataset.readingMode = view === 'list' ? 'progress' : view;
  const navigation = historyMapReading(vc, plan, item => { map.enter(item); choose('map'); }, () => choose('history'));
  const change = (mode: DetailView) => {
    if (mode === 'history' && navigation.visiting) { navigation.back(); return; }
    navigation.cancel();
    if (mode === 'list' && mapShown) { map.leave(true); return; }
    if (mode === 'map') map.enter(); else map.leave();
    choose(mode);
  };
  const retrospective = taskHistoryReading(vc, plan, () => { vc.reading?.remember({ historyOpen: true }); choose('history'); }, navigation.link);
  // A plan without a document has no Document to choose; one that is open, or failed to read, keeps its place.
  const viewSwitch = pane.switchable ? shell.switchView(view, change, env.locale, listFilterFor(vc.reading, plan, vc.detail(plan), pending), plan.document.state !== 'unbound') : undefined;
  const loaded = vc.detail(plan), detail = loaded?.state === 'ready' && loaded.value.revision === plan.revision ? loaded.value : null;
  /** The plan's Map at one task, as it is now or as one report had it. */
  const onMap = (id: string | null, at?: { scope: string; revision: number }) => {
    navigation.cancel();
    if (at) shell.replay.goTo(at.scope, at.revision);
    map.enter(id && detail?.items.some(i => i.id === id && i.kind === 'task') ? id : undefined); choose('map');
  };
  // The map keeps its own header, which holds the switch.
  if (viewSwitch && !mapShown) host.append(viewSwitch);
  const documentHooks = { get: () => vc.document(plan), request: () => vc.requestDocument(plan) };
  shell.pickTask = pane.switchable ? id => onMap(id) : null;
  if (mapShown) {
    const mapHost = testid(el('div', 'ap-map-host'), 'map-host');
    host.append(mapHost);
    const bound = vc.read?.binding;
    const timeline = plan.revision > 1 ? planTimeline(vc, plan, null) : null;
    const { strip, moment } = shell.replay.paint({
      timeline, plan, detail, locale: env.locale, progress: shell.progress,
      pill: shell.pill, asks: !!bound?.verified && bound.sourceId === plan.sourceId,
      pick: id => { map.revealTask(id); }, show: map.showMoment, say: map.say, camera: map.camera, history: () => change('history'),
    });
    // Without a timeline to draw, the row says what is under way and what can start.
    const row = strip ?? nowNext({ plan, detail, own: !!bound?.verified && bound.sourceId === plan.sourceId, locale: env.locale, pick: id => { map.revealTask(id); } });
    const painted = map.paint(mapHost, vc, { plan, viewSwitch, scope: pane.scope, runs: pane.runs, census: pane.census(), strip: row, awaits: !strip && plan.lifecycle === 'active' && (plan.revision === 1 || !!timeline?.data), moment, answering: pane.answering?.() ?? null });
    navigation.map(mapHost, painted);
    shell.progress?.line.select(painted.selected); shell.replay.select(painted.selected);
    shell.pickTask = id => { map.revealTask(id); };
  } else if (view === 'document') {
    const block = documentBlock(plan, env, 'inline', documentHooks);
    host.append(documentView(host, env.locale, shell.documentBack(change), block, pane.comparison?.() ?? undefined));
  } else if (view === 'history') {
    const article = pane.historyLead ? testid(el('article', 'ap-plan'), `plan-${plan.id}`) : null;
    if (article) article.dataset.source = plan.sourceId;
    const into = article ?? host;
    const timeline = planTimeline(vc, plan, pane.runs?.panel?.read?.revision ?? null), notice = navigation.historyNotice();
    if (notice) into.append(notice);
    const rest = (box: HTMLElement) => {
      if (!vc.history(plan)) vc.requestHistory(plan);
      if (article) pane.historyLead!(box, navigation.link);
      const task = detail && retrospective.taskPicker(detail);
      if (task) box.append(task);
      box.append(revisionHistory(vc, plan, navigation.link));
    };
    if (timeline) {
      const { data, loading, failure, rows, retry, more } = timeline;
      into.append(timelineBlock({ data, loading, failure, rows, retry, more, detail, locale: env.locale, label: recordedLabel(plan, env) }));
      const moments = shell.replay.moments(timeline, detail);
      // Drawn before the tasks are known, so that nothing below moves when they arrive.
      if (data) into.append(updatesBlock(moments ?? timelineMoments(data, new Map()), { whole: !!moments, detail, tasks: data.tasks, locale: env.locale, reading: vc.reading, show: moments && pane.switchable ? (task, revision) => onMap(task, { scope: timeline.scope, revision }) : null }));
      moreHistory(into, vc.reading, env.locale, shell.unseenHistory || !data && !!failure || !!navigation.visiting, rest);
    } else rest(into);
    if (article) host.append(article);
  } else {
    // While the default view is undecided only the loading placeholder paints (no complete rows).
    const article = planDetail(plan, env, { detail: vc.detail(plan), retryDetail: vc.retry, document: documentHooks, taskHistory: retrospective.open },
      { document: 'omit', compareSession: pane.compareSession, reading: vc.reading, shell: true, pending });
    // An explicit task focus/reveal or pointer selection here is what Map opens on.
    map.listTargets(article);
    host.append(article);
    shell.pickTask = id => revealCurrentTask(article, plan, id, '');
  }
  const roster = pane.roster?.() ?? null;
  if (roster) host.append(roster);
  const workflows = pane.workflows?.(roster);
  if (workflows) host.append(workflows);
}
