// One frame's hold on OpenChamber's own plans and to-dos: the one project it follows, read to the end.
// A project ID names a folder path. It stays in memory here and is only handed back to the host.
import type { HostClient } from '@openchamber/sdk';
import { HOST_READ_LIMITS, listKnowledge, openKnowledgePlan, watchKnowledge, type HostReading, type KnowledgeData, type KnowledgePlan, type KnowledgeTodo, type OpenResult } from './host-reads.ts';
import { planProject, type LiveSnapshot } from './live.ts';

type KnowledgeHost = Pick<HostClient, 'onKnowledge' | 'listProjects' | 'listKnowledge' | 'openKnowledgePlan'>;
export type KnowledgeReading = HostReading<KnowledgeData>;

/** Longer than the one page the subscription carries. The host never calls such a list complete, not even on its last page. */
export const longKnowledge = (d: KnowledgeData) => Math.max(d.plansTotal, d.todosTotal) > HOST_READ_LIMITS.knowledgePage;

/** The host announces changes to its first page only, so the rest of a longer project is looked at again this often. */
const FULL_READ_MS = 60_000;

/**
 * Follows one project at a time. A project of one page is current through its subscription. A longer one is read again
 * page by page after each change, at most once per refresh of the frame (`poll`), and otherwise once a minute, because
 * every page makes the host read the whole project.
 */
export class ProjectKnowledge {
  private host: KnowledgeHost;
  private changed: () => void;
  private watch;
  private id: string | null = null;
  /** The last full read of a longer project, and the subscription's page that asked for the next one. */
  private full: KnowledgeReading | null = null;
  private page: KnowledgeData | null = null;
  private due = false;
  private readAt = 0;
  /** The full read in flight; a new project retires it. */
  private read: object | null = null;
  /** The host said that this project is gone, and its list has shown that since. */
  private absent = false;
  private refused = false;
  /** The frame is hidden: it reads nothing until it is shown. */
  private asleep: boolean;
  private quiet = false;
  /** Asked again after a failure, by the reader or by a restart, until there is an answer. */
  private again = false;
  private failed = false;
  /** What was last reported to the frame, see `report`. */
  private said = '';
  private last: { session: string; project: string } | null = null;

  constructor(host: KnowledgeHost, changed: () => void, hidden = false) {
    this.host = host; this.changed = changed; this.asleep = hidden;
    this.watch = watchKnowledge(host, () => this.moved());
  }

  /** The project on screen, or null for none. `live` shows when a removed project is listed again. */
  follow(id: string | null, live: LiveSnapshot) {
    // The project list is on its way back after a restart: nothing says yet that the project is no longer on screen.
    if (id === null && (live.projectsState === 'off' || live.projectsState === 'loading')) return;
    if (id !== this.id) {
      this.id = id; this.absent = false; this.again = this.failed = false; this.drop();
      // Whoever asks for this project paints it as loading already: nothing to report yet.
      this.quiet = true; this.watch.follow(id); this.quiet = false;
      this.said = this.look();
    } else if (id !== null && this.watch.current.status === 'missing' && live.projectsState === 'ready') {
      if (!live.projects.some(p => p.id === id)) this.absent = true;
      else if (this.absent) { this.absent = false; this.watch.restart(); }
    }
  }

  /** What is known of this project; nothing of any other. */
  of(id: string | null): KnowledgeReading {
    if (id === null) return { status: 'off', data: null };
    if (id !== this.id) return { status: 'loading', data: null };
    const now = this.watch.current;
    if (!now.data || !longKnowledge(now.data)) return now;
    if (!this.full) return { status: 'loading', data: null };
    // Without a full read the first page still stands, and its totals say that it is incomplete.
    return { status: now.status === 'ready' ? this.full.status : now.status, data: this.full.data ?? now.data };
  }

  /**
   * The project a session belongs to. The host's lists start again on every change of session, so until they are back a
   * session keeps the project it had.
   */
  projectOf(session: string, directory: string, live: LiveSnapshot): string | null {
    const project = planProject(session, directory, live);
    if (project) { this.last = { session, project: project.id }; return project.id; }
    const last = this.last;
    if (last?.session !== session || live.projectsState === 'ready' && !live.projects.some(p => p.id === last.project)) return null;
    return last.project;
  }

  /** False once the host has said that it does not offer this, or not to us. */
  get offered() { return !this.refused; }

  /**
   * OpenChamber notices a plan file edited as a file only when it is asked: the change then arrives like any other. One
   * page is enough to ask, because every page makes the host read the whole project.
   */
  refresh() {
    const id = this.id;
    if (id !== null && !this.asleep) void this.host.listKnowledge(id).catch(() => {});
  }

  open(projectId: string, planId: string): Promise<OpenResult> { return openKnowledgePlan(this.host, projectId, planId); }

  /** The host can drop subscriptions when the frame's context changes: call it wherever `LiveWorkspace.restart` is called. */
  restart() { this.watch.restart(); }
  /** For a new account, store or binding: nothing read before it may be shown again, not even for the same project ID. */
  reset() {
    this.last = null; this.absent = this.again = this.failed = false;
    this.drop(); this.watch.reset();
  }
  /** A failed read is being asked again, and nothing says yet how that ends. */
  get retrying() { return this.again; }
  /** The frame is hidden: the read in flight asks for no further page, and starts over when the frame is shown. */
  hidden() { this.asleep = true; if (this.read) { this.read = null; this.due = true; } }
  /** The frame is visible again: a subscription that failed is registered again, and a read that waited starts. */
  visible() {
    this.asleep = false;
    if (this.watch.current.status === 'failed') this.watch.restart();
    this.poll();
  }
  /** On the frame's own refresh: reads a longer project that has changed since, or was last read a minute ago. */
  poll() {
    const old = this.full?.status === 'ready' && this.watch.current.status === 'ready' && performance.now() - this.readAt >= FULL_READ_MS;
    if (this.due || old) this.readAll();
  }
  dispose() { this.id = null; this.again = false; this.drop(); this.watch.dispose(); }

  private drop() { this.full = null; this.page = null; this.due = false; this.read = null; }

  private moved() {
    const now = this.watch.current;
    if (now.status !== 'loading' && now.status !== 'off') this.refused = now.status === 'not-approved' || now.status === 'unsupported';
    if (now.status === 'loading') this.again ||= this.failed;
    if (!now.data) this.drop();
    else if (now.status === 'ready' && now.data !== this.page) {
      if (longKnowledge(now.data)) {
        this.page = now.data; this.due = true;
        if (!this.full || this.again) this.readAll();
      } else { this.drop(); this.page = now.data; }
    }
    this.report();
  }

  /** What a reader could see of the followed project. Waiting for it looks like nothing; a refusal takes the way in to it away. */
  private look() {
    const { status, data } = this.of(this.id), problem = this.again ? 'again' : status === 'failed' || status === 'missing' ? status : null;
    return problem || data || this.refused ? JSON.stringify([problem, data, this.refused]) : '';
  }
  /** The subscription starts again on every session switch. A repaint for nothing could swallow a click made just then. */
  private report() {
    if (this.quiet) return;
    if (this.watch.current.status !== 'loading' && !this.read && !(this.asleep && this.due)) { this.again = false; this.failed = this.of(this.id).status === 'failed'; }
    const look = this.look();
    if (look === this.said) return;
    this.said = look; this.changed();
  }

  private readAll() {
    const id = this.id;
    if (this.read || this.asleep || id === null) return;
    const read = this.read = {};
    this.due = false;
    void listKnowledge(this.host, id, () => this.read === read).then(result => {
      if (this.read !== read) return;
      this.read = null;
      // Not answered in full: asked again on the next refresh.
      if (result?.status !== 'ready') this.due = true; else this.readAt = performance.now();
      this.full = result?.status === 'ready' ? result : { status: 'failed', data: this.full?.data ?? result?.data ?? null };
      this.report();
    });
  }
}

/** Every plan whose last session is this one. The host does not check the link, and it proves nothing about tasks. */
export const plansOfSession = (reading: KnowledgeReading, session: string): KnowledgePlan[] =>
  reading.data?.plans.filter(p => p.sessionId === session) ?? [];

export interface TodoGroups { ready: KnowledgeTodo[]; blocked: { todo: KnowledgeTodo; waits: KnowledgeTodo[] }[]; done: KnowledgeTodo[] }
/**
 * To-dos as OpenChamber groups them: one waits while any to-do it depends on is open, and an ID that is not there counts as
 * met. For the entries of one project's reading only.
 */
export function groupTodos(todos: readonly KnowledgeTodo[]): TodoGroups {
  const byId = new Map(todos.map(t => [t.id, t]));
  const groups: TodoGroups = { ready: [], blocked: [], done: [] };
  for (const todo of todos) {
    if (todo.completed) { groups.done.push(todo); continue; }
    const waits = [...new Set(todo.dependsOn)].flatMap(id => { const other = byId.get(id); return other && !other.completed ? [other] : []; });
    if (waits.length) groups.blocked.push({ todo, waits }); else groups.ready.push(todo);
  }
  return groups;
}
