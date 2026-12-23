// Live SDK enrichment: current labels, location and activity for recorded plans.
// SDK lists are incomplete in-memory coverage, so every lookup says whether it is covered.
import type { HostClient } from '@openchamber/sdk';
import { directoryWithin } from './model.ts';
import { directoryKey } from './path.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { webDocumentUrl } from './web-url.ts';

// Mirrors of the SDK workspace types (not re-exported from the package entry).
export type LoadState = 'loading' | 'ready' | 'error';
export type Activity = 'unknown' | 'idle' | 'running' | 'retrying' | 'waiting-permission' | 'waiting-question';
export interface LiveProject { id: string; name: string; directory: string }
export interface LiveWorktree { directory: string; name: string; branch: string }
export interface KnownWorktree extends LiveWorktree { status: 'ready' | 'pending' | 'invalid' | 'missing' }
/** Literal host metadata. A link without an admitted URL is text-only. */
export interface LiveSessionLink {
  title: string;
  kind: 'issue' | 'change';
  url?: string;
  /** Host link time only, never progress or resource state. */
  linkedAt?: number;
}
export interface LiveSession {
  id: string; title: string; projectId: string; directory: string; parentId: string | null;
  archivedAt: number | null; worktree: LiveWorktree | null; activity: Activity; outcome: 'completed' | 'failed' | null;
  /** Host creation time: display order only, never an activity time. */
  createdAt?: number;
  agent?: string;
  links?: LiveSessionLink[];
  moreLinks?: boolean;
  /**
   * Transition evidence, numbered by the workspace's monotonic sequence (`LiveSnapshot.seq`):
   * `idleSeq` when this subscription itself saw the session go from active (running, retrying,
   * waiting) to idle, while it stays idle; `activeSeq` when it saw idle → active, while it stays
   * active. A first snapshot, an unchanged callback or a reload never sets either (a cached value
   * may describe an earlier execution); a new subscription starts without them. Callers compare a
   * number with the sequence current when they first displayed an execution (subagents.ts).
   */
  idleSeq?: number;
  activeSeq?: number;
}
export interface DirectoryCoverage { directory: string; state: LoadState }

export interface LiveSnapshot {
  projectsState: LoadState | 'off';
  projects: LiveProject[];
  worktrees: Map<string, { state: LoadState; records: KnownWorktree[] }>;
  /**
   * `coverage`: the host's per-directory session coverage of this snapshot; absent from older
   * fixtures/hosts. `reload`: present only while a loading snapshot of the same subscription keeps
   * the rows of its last ready snapshot; `complete` says whether that ready snapshot had complete
   * coverage (census.ts decides whether the retained rows are still current).
   */
  sessions: Map<string, { state: LoadState; records: LiveSession[]; coverage?: DirectoryCoverage[]; reload?: { complete: boolean } }>;
  /** Projects that wanted live coverage but were left out by the subscription cap. */
  capped: string[];
  /** Monotonic count of host activity transitions this workspace observed (never reset by restart). */
  seq?: number;
}

export const EMPTY_LIVE: LiveSnapshot = { projectsState: 'off', projects: [], worktrees: new Map(), sessions: new Map(), capped: [] };

// Opt-in immutable derivation snapshot. The workspace itself mutates its Maps; callers
// must create a new index when their entries change, not cache by progress revision.
const indexes = new WeakMap<LiveSnapshot, { sessions: Map<string, LiveSession | undefined>; projects: Map<string, LiveProject | undefined> }>();
export function indexedLive(snap: LiveSnapshot): LiveSnapshot {
  const copy = { ...snap, sessions: new Map(snap.sessions), worktrees: new Map(snap.worktrees) };
  const sessions = new Map<string, LiveSession | undefined>();
  for (const entry of copy.sessions.values()) {
    if (entry.state !== 'ready') continue;
    const seen = new Set<string>();
    for (const r of entry.records) {
      if (seen.has(r.id)) continue; // The direct resolver uses the first match in each stream.
      seen.add(r.id);
      const before = sessions.get(r.id);
      if (sessions.has(r.id) && (!before || before.projectId !== r.projectId || directoryKey(before.directory) !== directoryKey(r.directory))) sessions.set(r.id, undefined);
      else sessions.set(r.id, r);
    }
  }
  indexes.set(copy, { sessions, projects: new Map() });
  return copy;
}

/** Optional host context, never task evidence. Addresses stay in the live guest reading. */
export function hostWorkContext(value: { agent?: unknown; links?: unknown }): Pick<LiveSession, 'agent' | 'links' | 'moreLinks'> {
  const text = (v: unknown): v is string => typeof v === 'string' && !!v.trim() && !/[\u0000-\u001f\u007f]/u.test(v);
  const agent = text(value.agent) ? value.agent.slice(0, 80) : undefined;
  const links: LiveSessionLink[] = [];
  let moreLinks = false;
  if (Array.isArray(value.links)) for (const link of value.links.slice(0, 100) as unknown[]) {
    if (!link || typeof link !== 'object') continue;
    const { title, kind, linkedAt, url: address } = link as Partial<Record<keyof LiveSessionLink, unknown>>;
    if (!text(title) || (kind !== 'issue' && kind !== 'change') || typeof linkedAt !== 'number' || !Number.isFinite(linkedAt) || linkedAt < 0 || typeof address !== 'string') continue;
    const url = webDocumentUrl(address);
    if (!url) continue;
    if (links.length === 5) { moreLinks = true; break; }
    links.push({ title: title.slice(0, 200), kind, url, linkedAt });
  }
  return { ...(agent ? { agent } : {}), ...(links.length ? { links } : {}), ...(moreLinks ? { moreLinks: true } : {}) };
}

/** A proven session, named in its project's stream. */
export interface SessionSource { project: string; session: string }
/** The tool a running session works with: the call running now, or the one that ended last while the agent thinks. */
export interface SessionTool {
  name: string;
  /** Relative to the session's directory; null when the call names no file or its path cannot be shown. */
  target: string | null;
}
// Beside the records, not a field of them: it changes with every call, and what compares, counts or copies sessions must
// not see it. It goes with its record, so a replaced or dropped snapshot leaves none behind.
const tools = new WeakMap<LiveSession, SessionTool>();
export const sessionTool = (record: LiveSession): SessionTool | null => tools.get(record) ?? null;
/** Control, line-break, zero-width and direction characters: such a value could show as something it is not. */
const UNSAFE_LINE = /[\u0000-\u001f\u007f-\u009f\u061c\u2028\u2029\u200b-\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
const TOOL_LIMITS = { name: 64, target: 1024 } as const;
/** Keeps the host's optional `tool` for a running session's record. A doubtful name drops it all, a doubtful path only the path. */
export function keepSessionTool(record: LiveSession, value: unknown): LiveSession {
  if (record.activity !== 'running' || !value || typeof value !== 'object') return record;
  const text = (v: unknown, limit: number): v is string => typeof v === 'string' && v.length <= limit && !!v.trim() && !UNSAFE_LINE.test(v);
  const { name, target } = value as Partial<Record<keyof SessionTool, unknown>>;
  if (text(name, TOOL_LIMITS.name)) tools.set(record, { name, target: text(target, TOOL_LIMITS.target) ? target : null });
  return record;
}

/**
 * Whether a session stream's rows are current: a ready snapshot with complete coverage, or the host's periodic
 * loading → ready reload of the same subscription keeping the rows of such a snapshot, while no directory reports
 * failure. Failed or absent coverage, an incomplete retained snapshot and a refused stream are not.
 */
export function sessionsCurrent(entry: { state: LoadState; coverage?: DirectoryCoverage[]; reload?: { complete: boolean } }) {
  if (!entry.coverage) return false;
  if (entry.state === 'loading') return entry.reload?.complete === true && !entry.coverage.some((c) => c.state === 'error');
  return entry.state === 'ready' && !entry.coverage.some((c) => c.state !== 'ready');
}

export type Coverage =
  | { kind: 'live'; session: LiveSession; project?: LiveProject }
  | { kind: 'loading' }
  | { kind: 'error' }
  | { kind: 'not-seen'; project?: LiveProject }
  | { kind: 'untracked' };

/** SDK path IDs and captured repository IDs are different namespaces. Only an exact
 * configured checkout or a ready, unambiguous worktree establishes membership. Broad
 * containment (notably Home) cannot establish ownership of an unknown checkout. */
export function projectFor(directory: string, snap: LiveSnapshot): LiveProject | undefined {
  if (!directory) return undefined;
  const dir = directoryKey(directory);
  const index = indexes.get(snap);
  if (index?.projects.has(dir)) return index.projects.get(dir);
  const matches = snap.projects.filter((p) => {
    if (dir === directoryKey(p.directory)) return true;
    const trees = snap.worktrees.get(p.id);
    return trees?.state === 'ready' && trees.records.some((w) => w.status === 'ready' && directoryWithin(dir, w.directory));
  });
  const result = matches.length === 1 ? matches[0] : undefined;
  index?.projects.set(dir, result);
  return result;
}

export function findSession(id: string, snap: LiveSnapshot): LiveSession | undefined {
  const index = indexes.get(snap);
  if (index) return index.sessions.get(id);
  let found: LiveSession | undefined;
  for (const entry of snap.sessions.values()) {
    if (entry.state !== 'ready') continue;
    const hit = entry.records.find((r) => r.id === id);
    if (hit && found && (hit.projectId !== found.projectId || directoryKey(hit.directory) !== directoryKey(found.directory))) return undefined;
    if (hit) found = hit;
  }
  return found;
}

/** One resolver for board membership and the session streams that can enrich it. */
export function planProject(sessionId: string, directory: string, snap: LiveSnapshot) {
  const session = findSession(sessionId, snap);
  return (session ? snap.projects.find((p) => p.id === session.projectId) : undefined) ?? projectFor(directory, snap);
}

export function coverageFor(sessionId: string, directory: string, snap: LiveSnapshot): Coverage {
  const session = findSession(sessionId, snap);
  if (session) return { kind: 'live', session, project: snap.projects.find((p) => p.id === session.projectId) };
  if (snap.projectsState === 'loading') return { kind: 'loading' };
  if (snap.projectsState === 'error') return { kind: 'error' };
  const project = projectFor(directory, snap);
  const entry = project ? snap.sessions.get(project.id) : undefined;
  if (!project && snap.projects.some((p) => snap.worktrees.get(p.id)?.state === 'loading')) return { kind: 'loading' };
  if (!project && snap.projects.some((p) => snap.worktrees.get(p.id)?.state === 'error')) return { kind: 'error' };
  if (!project || !entry) return { kind: 'untracked' };
  if (entry.state === 'loading') return { kind: 'loading' };
  if (entry.state === 'error') return { kind: 'error' };
  return { kind: 'not-seen', project };
}

/** Navigation only to a session this host currently lists; anything else has no target. */
export const canNavigate = (c: Coverage): c is Extract<Coverage, { kind: 'live' }> => c.kind === 'live';

/**
 * Navigation needs both: the plan's source is the service's verified binding, and the
 * session is in this host's current SDK coverage. Anything else stays readable only.
 */
export const canOpen = (planSourceId: string, boundSource: string | null, c: Coverage) => boundSource !== null && planSourceId === boundSource && canNavigate(c);

export const ACTIVITY_LABEL: Record<Activity, string> = {
  running: 'Running', retrying: 'Retrying', 'waiting-permission': 'Waiting for permission', 'waiting-question': 'Waiting for an answer', idle: 'Idle', unknown: 'State unknown',
};
export const ACTIVITY_TONE: Record<Activity, 'info' | 'warning' | 'neutral'> = {
  running: 'info', retrying: 'warning', 'waiting-permission': 'warning', 'waiting-question': 'warning', idle: 'neutral', unknown: 'neutral',
};

const LIVE_TEXT = {
  en: { activity: ACTIVITY_LABEL, checking: 'Checking…', unavailable: 'Live state unavailable', notOpen: 'Not open in this window', session: (id: string) => `Session ${id}` },
  ru: {
    activity: { running: 'Работает', retrying: 'Повторяет попытку', 'waiting-permission': 'Ожидает разрешения', 'waiting-question': 'Ожидает ответа', idle: 'Бездействует', unknown: 'Состояние неизвестно' },
    checking: 'Проверка…', unavailable: 'Текущее состояние недоступно', notOpen: 'Не открыта в этом окне', session: (id: string) => `Сессия ${id}`,
  },
  'zh-CN': {
    activity: { running: '运行中', retrying: '正在重试', 'waiting-permission': '等待授权', 'waiting-question': '等待回答', idle: '空闲', unknown: '状态未知' },
    checking: '正在检查…', unavailable: '实时状态不可用', notOpen: '未在此窗口打开', session: (id: string) => `会话 ${id}`,
  },
} satisfies Record<InterfaceLanguage, { activity: Record<Activity, string>; checking: string; unavailable: string; notOpen: string; session: (id: string) => string }>;

/** Plain-language live state for a session, distinct from task progress. */
export function liveLabel(c: Coverage, locale: InterfaceLanguage = 'en'): { label: string; tone: 'info' | 'warning' | 'neutral'; activity?: Activity } {
  const text = LIVE_TEXT[locale];
  if (c.kind === 'live') return { label: text.activity[c.session.activity], tone: ACTIVITY_TONE[c.session.activity], activity: c.session.activity };
  if (c.kind === 'loading') return { label: text.checking, tone: 'neutral' };
  if (c.kind === 'error') return { label: text.unavailable, tone: 'neutral' };
  if (c.kind === 'untracked') return { label: text.unavailable, tone: 'neutral' };
  return { label: text.notOpen, tone: 'neutral' };
}

const ACTIVE = new Set<Activity>(['running', 'retrying', 'waiting-permission', 'waiting-question']);
/** Transition records per session stream: the host lists at most 2,000 sessions. */
const SEEN_LIMIT = 4000;

/** OpenChamber accepts this many live subscriptions per frame, counted over every kind. */
export const HOST_SUBSCRIPTIONS = 32;
/** Kept free of workspace streams: one for project knowledge and one for workflow runs (host-reads.ts). */
export const RESERVED_SUBSCRIPTIONS = 2;

type Unsub = () => void;
type Subscription = { release: Promise<Unsub | null> };
type WorkspaceHost = Pick<HostClient, 'onProjects' | 'onWorktrees' | 'onSessions'>;

/**
 * One projects stream, at most maxSessions session streams, and the remaining unreserved
 * slots for configured-project worktree discovery, in the host's project order. Discovery never
 * opens projects or subscribes to all sessions. Unwatched projects remain unknown, not negative evidence.
 */
export class LiveWorkspace {
  private snap: LiveSnapshot = { ...EMPTY_LIVE, worktrees: new Map(), sessions: new Map() };
  /** Host activity transitions observed; monotonic across restarts so old numbers never qualify. */
  private seq = 0;
  private projectsSub: Subscription | null = null;
  private subs = new Map<string, Subscription>();
  private trees = new Map<string, Subscription>();
  private disposed = false;
  private started = false;
  private wanted: string[] = [];
  private queued = false;
  private releasing: Promise<unknown>[] = [];
  private host: WorkspaceHost;
  private maxSessions: number;
  private onChange: () => void;

  constructor(host: WorkspaceHost, maxSessions: number, onChange: () => void) {
    this.host = host;
    this.maxSessions = Math.max(0, Math.min(16, maxSessions));
    this.onChange = onChange;
  }

  get snapshot() { return this.snap; }
  get subscriptionCount() { return (this.projectsSub ? 1 : 0) + this.subs.size + this.trees.size; }
  get sessionSubscriptionCount() { return this.subs.size; }

  start() {
    if (this.started || this.disposed) return;
    this.started = true;
    this.snap = { ...this.snap, projectsState: 'loading' };
    this.queue();
  }

  /** Subscribe to exactly these projects' sessions (first `maxSessions` of them). */
  want(projectIds: string[]) {
    if (this.disposed) return;
    this.wanted = [...new Set(projectIds)];
    this.queue();
  }

  private release(sub: Subscription) {
    this.releasing.push(sub.release.then((u) => u?.()));
  }

  /** Wait for old unsubscribe promises before replacing their slots, including restarts.
   * Tokens invalidate callbacks immediately, even if the host resolves cleanup late. */
  private queue() {
    if (this.queued) return;
    this.queued = true;
    queueMicrotask(async () => {
      while (this.releasing.length) await Promise.allSettled(this.releasing.splice(0));
      this.queued = false;
      if (!this.started || this.disposed) return;
      this.reconcile();
    });
  }

  private reconcile() {
    if (!this.projectsSub) {
      const sub: Subscription = { release: Promise.resolve(null) };
      this.projectsSub = sub;
      sub.release = this.host.onProjects((s) => {
        if (this.projectsSub !== sub) return;
        // A reused path ID with a changed root is a different discovery scope.
        for (const p of this.snap.projects) if (!s.projects.some((n) => n.id === p.id && directoryKey(n.directory) === directoryKey(p.directory)) || s.state !== 'ready') this.drop(p.id);
        this.snap = { ...this.snap, projectsState: s.state, projects: s.state === 'ready' ? s.projects : [] };
        this.queue(); this.onChange();
      }).catch(() => {
        if (this.projectsSub === sub) {
          for (const p of this.snap.projects) this.drop(p.id);
          this.snap = { ...this.snap, projectsState: 'error', projects: [] };
          this.queue(); this.onChange();
        }
        return null;
      });
    }
    const projects = this.snap.projects;
    const discover = projects.slice(0, HOST_SUBSCRIPTIONS - RESERVED_SUBSCRIPTIONS - 1 - this.maxSessions).map((p) => p.id);
    const wanted = this.wanted.filter((id) => projects.some((p) => p.id === id));
    const keep = wanted.slice(0, this.maxSessions);
    const capped = wanted.slice(this.maxSessions);
    let changed = capped.join() !== this.snap.capped.join();
    this.snap.capped = capped;
    for (const [id, sub] of this.subs) if (!keep.includes(id)) {
      this.subs.delete(id); this.snap.sessions.delete(id); this.release(sub); changed = true;
    }
    for (const [id, sub] of this.trees) if (!discover.includes(id)) {
      this.trees.delete(id); this.snap.worktrees.delete(id); this.release(sub); changed = true;
    }
    if (this.releasing.length) { this.queue(); if (changed) this.onChange(); return; }
    for (const id of discover) if (!this.trees.has(id)) {
      const sub: Subscription = { release: Promise.resolve(null) };
      this.trees.set(id, sub);
      this.snap.worktrees.set(id, { state: 'loading', records: [] }); changed = true;
      sub.release = this.host.onWorktrees(id, (s) => {
        if (this.trees.get(id) !== sub) return;
        const previous = this.snap.worktrees.get(id);
        const records = s.state === 'ready' ? s.worktrees : [];
        const membership = (rows: KnownWorktree[]) => JSON.stringify(rows.map((w) => [w.directory, w.status]));
        const changed = previous?.state !== s.state || membership(previous?.records ?? []) !== membership(records);
        this.snap.worktrees.set(id, { state: s.state, records });
        // Membership removal must not leave stale session enrichment claiming ownership.
        const sessionSub = this.subs.get(id);
        if (changed && sessionSub) { this.subs.delete(id); this.snap.sessions.delete(id); this.release(sessionSub); }
        this.queue(); this.onChange();
      }).catch(() => {
        if (this.trees.get(id) === sub) {
          this.snap.worktrees.set(id, { state: 'error', records: [] });
          const sessionSub = this.subs.get(id);
          if (sessionSub) { this.subs.delete(id); this.snap.sessions.delete(id); this.release(sessionSub); }
          this.queue(); this.onChange();
        }
        return null;
      });
    }
    if (this.releasing.length) { this.queue(); if (changed) this.onChange(); return; }
    for (const id of keep) if (!this.subs.has(id)) {
      const sub: Subscription = { release: Promise.resolve(null) };
      this.subs.set(id, sub);
      this.snap.sessions.set(id, { state: 'loading', records: [] }); changed = true;
      // No receipt times: a snapshot's arrival (first one after subscribing, a periodic loading →
      // ready reload, an unchanged callback) is not activity, so nothing here is stamped "now".
      // Transition evidence only: per session, its last activity in this subscription and the
      // sequence numbers of transitions seen here (bounded like the host's own session cap).
      const seen = new Map<string, { activity: Activity; idleSeq?: number; activeSeq?: number }>();
      let lastReady: LiveSession[] | null = null;
      let lastReadyComplete = false;
      sub.release = this.host.onSessions(id, (s) => {
        if (this.subs.get(id) !== sub) return;
        const coverage = s.coverage.map((c) => ({ directory: c.directory, state: c.state }));
        if (s.state !== 'ready') {
          // A reload keeps the last ready rows (as not current, census.ts); a failure shows none.
          const reload = s.state === 'loading' && lastReady !== null;
          this.snap.sessions.set(id, { state: s.state, records: reload ? lastReady! : [], coverage, ...(reload ? { reload: { complete: lastReadyComplete } } : {}) });
          this.onChange();
          return;
        }
        const records = s.sessions.map((r): LiveSession => {
          const before = seen.get(r.id);
          let idleSeq: number | undefined, activeSeq: number | undefined;
          if (r.activity === 'idle') idleSeq = before && ACTIVE.has(before.activity) ? ++this.seq : before?.activity === 'idle' ? before.idleSeq : undefined;
          else if (ACTIVE.has(r.activity)) activeSeq = before?.activity === 'idle' ? ++this.seq : before && ACTIVE.has(before.activity) ? before.activeSeq : undefined;
          seen.set(r.id, { activity: r.activity, idleSeq, activeSeq });
          return keepSessionTool({ id: r.id, title: r.title, projectId: r.projectId, directory: r.directory, parentId: r.parentId, archivedAt: r.archivedAt, worktree: r.worktree ? { directory: r.worktree.directory, name: r.worktree.name, branch: r.worktree.branch } : null, activity: r.activity, outcome: r.outcome, createdAt: Number.isFinite(r.createdAt) ? r.createdAt : undefined, ...hostWorkContext(r), ...(idleSeq !== undefined ? { idleSeq } : {}), ...(activeSeq !== undefined ? { activeSeq } : {}) }, r.tool);
        });
        if (seen.size > SEEN_LIMIT) { const listed = new Set(s.sessions.map((r) => r.id)); for (const id of seen.keys()) if (!listed.has(id)) seen.delete(id); }
        lastReady = records;
        lastReadyComplete = coverage.every((c) => c.state === 'ready');
        this.snap.sessions.set(id, { state: 'ready', records, coverage });
        this.snap.seq = this.seq;
        this.onChange();
      }).catch(() => {
        if (this.subs.get(id) === sub) { this.snap.sessions.set(id, { state: 'error', records: [] }); this.onChange(); }
        return null;
      });
    }
    if (changed) this.onChange();
  }

  private drop(id: string) {
    for (const map of [this.subs, this.trees]) {
      const sub = map.get(id);
      if (sub) { map.delete(id); this.release(sub); }
    }
    this.snap.sessions.delete(id); this.snap.worktrees.delete(id);
  }

  /**
   * Re-subscribe everything. The host may drop a frame's workspace subscriptions on a context
   * change (session navigation) without telling the guest, so callers restart on those changes.
   */
  restart() {
    if (this.disposed) return;
    this.clear();
    this.started = false;
    this.start();
    this.onChange();
  }

  private clear() {
    for (const id of new Set([...this.subs.keys(), ...this.trees.keys()])) this.drop(id);
    if (this.projectsSub) this.release(this.projectsSub);
    this.projectsSub = null;
    this.snap = { ...EMPTY_LIVE, worktrees: new Map(), sessions: new Map(), seq: this.seq };
  }

  dispose() {
    this.disposed = true;
    this.clear();
    this.queue();
  }
}

type SessionCase = 'genitive' | 'accusative' | 'instrumental';
export type SessionLabel = (id: string, grammar?: SessionCase) => string;
const RU_SESSION_CASE: Record<SessionCase, string> = { genitive: 'сессии', accusative: 'сессию', instrumental: 'сессией' };

export function sessionFallback(suffix: string, locale: InterfaceLanguage, grammar?: SessionCase) {
  if (locale === 'ru' && grammar) return `${RU_SESSION_CASE[grammar]} ${suffix}`;
  return LIVE_TEXT[locale].session(suffix);
}

/** Keep the host title verbatim. Russian inflects the session noun, not the title or ID. */
export function sessionLabel(id: string, snap: LiveSnapshot, locale: InterfaceLanguage = 'en', grammar?: SessionCase, hideIdentifier = false) {
  const s = findSession(id, snap);
  const short = hideIdentifier ? '' : id.length > 10 ? `…${id.slice(-6)}` : id;
  if (locale === 'ru' && grammar) return s?.title ? sessionFallback(s.title, locale, grammar) : sessionFallback(short, locale, grammar).trim();
  if (s?.title) return s.title;
  return sessionFallback(short, locale).trim();
}
