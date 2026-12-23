// One plan's reading below its heading: the view switch and the Map, List, Document or History it chose.
// The rail and the board draw it with this one builder; what each does differently is an option.
import type { ViewContext } from './view-context.ts';
import type { Census } from './census.ts';
import type { RunRequest } from '../../shared/subagent-runs.ts';
import type { RunsPanel } from './runs.ts';
import { cleanupBlock } from './cleanup-view.ts';
import { el, testid } from './components.ts';
import type { DetailView } from './default-view.ts';
import type { MapFrame } from './dependency-map-frame.ts';
import { documentBlock, documentView } from './document-view.ts';
import { historyMapReading, type HistoryMapLink } from './history-map-reading.ts';
import type { PlanView } from './model.ts';
import { planDetail } from './plan-detail.ts';
import { listFilterFor } from './plan-header.ts';
import type { ProgressShell } from './progress-shell.ts';
import { revisionHistory } from './revision-history-reading.ts';
import { taskHistoryReading } from './task-history-reading.ts';
import { historyTimeline, showUpdates } from './timeline-reading.ts';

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
  const retrospective = taskHistoryReading(vc, plan, () => { showUpdates(vc.reading); choose('history'); }, navigation.link);
  const viewSwitch = pane.switchable ? shell.switchView(view, change, env.locale, listFilterFor(vc.reading, plan, vc.detail(plan), pending)) : undefined;
  // The map keeps its own header, which holds the switch.
  if (viewSwitch && !mapShown) host.append(viewSwitch);
  const documentHooks = { get: () => vc.document(plan), request: () => vc.requestDocument(plan) };
  if (mapShown) {
    const mapHost = testid(el('div', 'ap-map-host'), 'map-host');
    host.append(mapHost);
    navigation.map(mapHost, map.paint(mapHost, vc, { plan, viewSwitch, scope: pane.scope, runs: pane.runs, census: pane.census() }));
  } else if (view === 'document') {
    const block = documentBlock(plan, env, 'inline', documentHooks);
    host.append(documentView(host, env.locale, shell.documentBack(change), block, pane.comparison?.() ?? undefined));
  } else if (view === 'history') {
    const article = pane.historyLead ? testid(el('article', 'ap-plan'), `plan-${plan.id}`) : null;
    if (article) article.dataset.source = plan.sourceId;
    const into = article ?? host;
    const timeline = historyTimeline(vc, plan, pane.runs?.panel?.read?.revision ?? null);
    if (timeline) into.append(timeline.choice);
    if (timeline?.body) into.append(timeline.body);
    else {
      if (!vc.history(plan)) vc.requestHistory(plan);
      const notice = navigation.historyNotice();
      if (notice) into.append(notice);
      if (article) pane.historyLead!(article, navigation.link);
      const current = vc.detail(plan);
      const task = current?.state === 'ready' && retrospective.taskPicker(current.value);
      if (task) into.append(task);
      into.append(revisionHistory(vc, plan, navigation.link));
    }
    if (article) host.append(article);
  } else {
    // While the default view is undecided only the loading placeholder paints (no complete rows).
    const article = planDetail(plan, env, { detail: vc.detail(plan), retryDetail: vc.retry, document: documentHooks, taskHistory: retrospective.open },
      { document: 'omit', compareSession: pane.compareSession, reading: vc.reading, shell: true, pending });
    // An explicit task focus/reveal or pointer selection here is what Map opens on.
    map.listTargets(article);
    host.append(article);
  }
  const roster = pane.roster?.() ?? null;
  if (roster) host.append(roster);
  const workflows = pane.workflows?.(roster);
  if (workflows) host.append(workflows);
  // The incomplete-count indicator mounts after this (app.ts).
  host.append(cleanupBlock(vc, plan));
}
