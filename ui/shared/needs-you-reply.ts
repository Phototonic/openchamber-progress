// An answer the person types in Needs you: its text, where the button can take it, and what became of it. No DOM (reply-box.ts).
//
// Nothing is ever sent. On the rail the waiting session opens and the answer is added to its message box, only once the host itself
// names that session as the visible one. The board closes when a chat opens, so it hands the answer to the rail, which does the same.
// A chat of another project or worktree would end the rail too, so there the answer is copied first and pasted by the person.
// The text lives in this frame's memory only (docs/ui/needs-you.md, Answering).
import type { HostClient } from '@openchamber/sdk';
import { copyText } from './clipboard.ts';
import type { Env } from './components.ts';
import { PANEL_ID, PANEL_SURFACE_ID } from './config.ts';
import { composeWhenVisible } from './continue-session.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import type { LiveSession, LiveSnapshot } from './live.ts';
import type { InboxRowView } from './model.ts';
import { directoryKey } from './path.ts';
import type { ReplyItem } from './session-context.ts';
import { SETUP_GUIDE_URL } from './setup.ts';
import { newOperationId } from './setup-steps.ts';

/** Longest answer, in characters. Escaped and with the longest titles it still fits the host's 16,000 for a draft and for an item. */
export const ANSWER_MAX = 7000;
const ITEM_DATA_MAX = 16_000;
/** The host delivers an item for up to 19 s; an older one belongs to an attempt that has ended. */
const ITEM_MS = 20_000;
/** A board that is still open this long after its hand-over did not see the chat open. */
const CLOSE_MS = 6000;
/** The host answered, and the item did not reach the rail. */
const NOT_DELIVERED: readonly unknown[] = ['UNSUPPORTED', 'NO_DIRECTORY', 'HOST_REJECTED'];

const REPLY_COPY = {
  en: {
    open: 'Open session', copy: 'Copy reply', unavailable: 'This session is not available here.', gone: 'That no longer waits for you',
    frame: (task: string, plan: string) => `Reply about “${task}” in “${plan}”:\n\n`,
    placeholder: 'Your answer', label: (task: string) => `Answer to “${task}”`, add: 'Add to chat', copyOpen: 'Copy and open',
    sendThere: 'You press Send in the chat.', pasteThere: 'You paste it in the session that asked.',
    added: 'Added to the chat. You send it there.', again: 'This adds a second message.', unsure: 'Check the chat’s message box first.',
    copied: 'Copied. Paste it in the session that asked.', noCopy: 'Could not copy.', notAdded: 'Your answer is not in the chat.',
    changed: 'The request changed. Check your answer.', excess: (n: string) => n === '1' ? 'Remove 1 character.' : `Remove ${n} characters.`,
    mark: 'Unsent answer', guard: (task: string) => `Unsent answer: “${task}”`,
  },
  ru: {
    open: 'Открыть сессию', copy: 'Скопировать ответ', unavailable: 'Эта сессия здесь недоступна.', gone: 'Это больше не ждёт вас',
    frame: (task: string, plan: string) => `Ответ по задаче «${task}» в плане «${plan}»:\n\n`,
    placeholder: 'Ваш ответ', label: (task: string) => `Ответ на «${task}»`, add: 'Добавить в чат', copyOpen: 'Скопировать и открыть',
    sendThere: 'Отправите сами в чате.', pasteThere: 'Вставите сами в сессию, где задан вопрос.',
    added: 'Добавлено в чат. Отправка за вами.', again: 'Это добавит второе сообщение.', unsure: 'Сначала проверьте поле сообщения чата.',
    copied: 'Скопировано. Вставьте в сессию, где задан вопрос.', noCopy: 'Не удалось скопировать.', notAdded: 'Ответа нет в чате.',
    changed: 'Запрос изменился. Проверьте ответ.', excess: (n: string) => `Лишних символов: ${n}.`,
    mark: 'Неотправленный ответ', guard: (task: string) => `Неотправленный ответ: «${task}»`,
  },
  'zh-CN': {
    open: '打开会话', copy: '复制回复', unavailable: '此会话在这里不可用。', gone: '该事项不再等待你处理',
    frame: (task: string, plan: string) => `关于“${plan}”中“${task}”的回复：\n\n`,
    placeholder: '你的回复', label: (task: string) => `回复“${task}”`, add: '添加到聊天', copyOpen: '复制并打开',
    sendThere: '由你在聊天中发送。', pasteThere: '由你粘贴到提问的会话中。',
    added: '已添加到聊天，由你在那里发送。', again: '这会再添加一条消息。', unsure: '请先检查聊天输入框。',
    copied: '已复制，请粘贴到提问的会话中。', noCopy: '无法复制。', notAdded: '回复未添加到聊天。',
    changed: '请求已更改，请检查你的回复。', excess: (n: string) => `请删去 ${n} 个字符。`,
    mark: '未发送的回复', guard: (task: string) => `未发送的回复：“${task}”`,
  },
} satisfies Record<InterfaceLanguage, Record<string, unknown>>;
export const replyCopy = (locale: string) => REPLY_COPY[resolveLanguage('auto', locale)];

/** What a title may not bring into one line: control, line-break and invisible format characters, such as tag characters, which could carry
 * words that the person does not see in the draft. The joiners U+200C and U+200D stay. */
const UNSAFE_TITLE = /(?![\u200c\u200d])[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\p{Cs}]/gu;
const plain = (title: string) => title.replace(UNSAFE_TITLE, ' ');
/** The line that says what the answer is about: one session can wait for several tasks. */
export const replyFrame = (row: InboxRowView, locale: string) => replyCopy(locale).frame(plain(row.task.title), plain(row.planTitle));
/** The person's words, without control characters (line breaks and tabs stay), lone surrogates and outer blank space. */
const answerOf = (text: string) => text.replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f\p{Cs}]/gu, '').trim();

/** `chat`: added to the session's message box. `copy-open`: copied, then the session opens. `copy`: the session is not available here. */
export type ReplyRoute = 'chat' | 'copy-open' | 'copy';
export type ReplyState = 'typing' | 'busy' | 'added' | 'unsure' | 'copied' | 'uncopied';

export interface ReplyDeps {
  host: Pick<HostClient, 'openSession' | 'openSurface' | 'compose' | 'writeClipboard' | 'toast' | 'reportPageDirty'>;
  surface: 'panel' | 'page';
  /** The session the host shows now, never one this frame is pinned to. */
  visibleSession(): string | null;
  /** The folder of that session. */
  folder(): string | null;
  /** What the host lists now. */
  live(): LiveSnapshot;
  /** The rail is tied to a session, so the host may name that one instead of the visible chat. */
  tied(): boolean;
  /** The integration account; another one ends an attempt. */
  account(): string;
  /** The host asks before it leaves a page that reports unsaved text. */
  pageGuard(): boolean;
  /** Continue in new session is running: both move the visible chat. */
  otherBusy(): boolean;
  language(): InterfaceLanguage;
  announce(text: () => string): void;
  /** The answer is in the chat's message box: the list may close. */
  added(): void;
  /** Paint now. */
  changed(): void;
}

export interface ReplyView {
  text: string;
  state: ReplyState;
  route: ReplyRoute;
  button: string;
  line: string;
  /** The button does nothing now: an attempt is running, or the answer is too long. */
  disabled: boolean;
  /** Characters over the limit. */
  excess: number;
}

interface Answer {
  /** Names this answer for as long as its box keeps it, through every edit. The board hands the name over with the text. */
  draft: string;
  /** As last read; null for an answer from the board whose task this rail has not read yet. */
  row: InboxRowView | null;
  /** The blocker details the text answers. */
  revision: number | null;
  text: string;
  /** The words in it that an edited version from the board must not replace: typed here, or an earlier answer. Null when it is all the board's. */
  own: string | null;
  state: ReplyState;
  note: 'notAdded' | 'changed' | null;
  /** It may be in the chat already. */
  again: boolean;
  /** Not in the latest read; `gone`: and that read was complete. */
  missing: boolean;
  gone: boolean;
  /** Handed over by the board at this time. An inbox read that began before may be older than the board's and says nothing about it. */
  fresh: number | null;
  /** The side panel could not take it: copied from here on. */
  undelivered: boolean;
}
/** `own`: unsent text of this rail that an answer from the board is not to replace. It comes back with the outcome. */
interface Attempt { key: string; account: string; route: ReplyRoute; answer: Answer | null; own: string | null }
type Outcome = 'added' | 'notAdded' | 'unsure' | 'copied' | 'uncopied';

const newAnswer = (row: InboxRowView | null, revision: number | null, text: string, own: string | null, draft = newOperationId()): Answer =>
  ({ draft, row, revision, text, own, state: 'typing', note: null, again: false, missing: false, gone: false, fresh: null, undelivered: false });
const revisionOf = (row: InboxRowView) => row.blocker.state === 'reported' ? row.blocker.reportedRevision : null;
const unsent = (a: Answer) => (a.state === 'typing' || a.state === 'uncopied') && !!answerOf(a.text);

/** Like `findSession`, but a session stays listed while the host reloads its list and keeps the rows of the last one. */
function listedSession(id: string, live: LiveSnapshot): LiveSession | undefined {
  let found: LiveSession | undefined;
  for (const entry of live.sessions.values()) {
    if (entry.state !== 'ready' && !(entry.state === 'loading' && entry.reload)) continue;
    const hit = entry.records.find(r => r.id === id);
    if (hit && found && (hit.projectId !== found.projectId || directoryKey(hit.directory) !== directoryKey(found.directory))) return undefined;
    found = hit ?? found;
  }
  return found;
}

/** The answers of one frame, by task (`rowKey`), and the one attempt that may run. */
export class Replies {
  private readonly deps: ReplyDeps;
  private readonly answers = new Map<string, Answer>();
  private latest: { rows: Map<string, InboxRowView>; complete: boolean; since: number } | null = null;
  /** The tasks whose boxes are open, as of the last paint: one in the Needs you list, one in the map's details. */
  private readonly open = { list: null as string | null, map: null as string | null };
  private attempt: Attempt | null = null;
  private readonly taken = new Set<string>();
  private reported = false;
  private disposed = false;
  /** Of each painted box, by task: scrolls all of it into view while its field has focus. */
  readonly reveals = new Map<string, () => void>();

  constructor(deps: ReplyDeps) { this.deps = deps; }

  get busy() { return this.attempt !== null; }
  /** The page told the host that it holds an unsent answer, so the host asks before it leaves. */
  get dirty() { return this.reported; }
  /** An answer from the board waits for the next inbox read, also for one that changed nothing. */
  get fresh() { return [...this.answers.values()].some(a => a.fresh !== null); }

  private route(row: InboxRowView, env: Env): ReplyRoute {
    const a = this.answers.get(row.rowKey);
    if (a?.gone || env.boundSource === null || row.source !== env.boundSource) return 'copy';
    const session = listedSession(row.coordinatorSessionId, env.live), folder = this.deps.folder();
    if (!session) return 'copy';
    if (a?.undelivered) return 'copy-open';
    // A sub-agent chat has no message box: the text would wait there and land in the next chat.
    return session.parentId === null && folder && directoryKey(session.directory) === directoryKey(folder) && !(this.deps.surface === 'panel' && this.deps.tied()) ? 'chat' : 'copy-open';
  }

  view(row: InboxRowView, env: Env): ReplyView {
    const c = replyCopy(env.locale), a = this.answers.get(row.rowKey);
    const route = a?.state === 'busy' && this.attempt ? this.attempt.route : this.route(row, env);
    // What was copied for another place can be added here after all.
    if (a && route === 'chat' && (a.state === 'copied' || a.state === 'uncopied')) { a.state = 'typing'; this.guard(); }
    const text = a?.text ?? '', state = a?.state ?? 'typing', answer = answerOf(text), chat = route === 'chat';
    const excess = Math.max(0, [...answer].length - ANSWER_MAX);
    const note = !a || !answer ? null : a.state === 'typing' || a.state === 'busy' ? a.note ?? (a.again ? 'again' : null) : a.state === 'uncopied' ? 'noCopy' : a.state;
    return {
      text, state, route, excess,
      button: route === 'copy' ? c.copy : !answer || state !== 'typing' && state !== 'busy' ? c.open : chat ? c.add : c.copyOpen,
      line: excess ? c.excess(excess.toLocaleString(env.locale)) : a?.gone ? c.gone : route === 'copy' ? c.unavailable : note ? c[note] : chat ? c.sendThere : c.pasteThere,
      disabled: excess > 0 || this.busy || this.deps.otherBusy(),
    };
  }

  /** Never repaints: the box updates its own button and line. */
  type(row: InboxRowView, text: string) {
    const a = this.answers.get(row.rowKey);
    if (a?.state === 'busy') return;
    if (!a) {
      const next = newAnswer(row, revisionOf(row), text, text);
      this.answers.set(row.rowKey, next);
      this.reconcile(row.rowKey, next);
    } else {
      a.text = a.own = text; a.state = 'typing';
      // A change the paint has not shown yet still has to be seen.
      if (a.revision === revisionOf(row)) a.note = null;
    }
    this.guard();
  }

  /** `shown`: the button's label at the press. It only does what it said. */
  async press(row: InboxRowView, env: Env, shown: string): Promise<void> {
    const v = this.view(row, env), a = this.answers.get(row.rowKey), answer = answerOf(v.text);
    // The button only says that it does nothing now.
    if (v.excess && !this.disposed) this.deps.announce(() => v.line);
    if (v.disabled || this.disposed) return;
    if (v.button !== shown || a && unsent(a) && a.revision !== revisionOf(row)) { this.deps.changed(); return; }
    if (v.button === replyCopy(env.locale).open) { env.openSession?.(row.coordinatorSessionId); return; }
    const head = replyFrame(row, env.locale), message = head + answer, session = row.coordinatorSessionId;
    const attempt = this.begin(row.rowKey, answer && a ? a : null, v.route);
    if (v.route === 'chat') {
      if (this.deps.surface === 'panel') { await this.toChat(attempt, session, message); return; }
      const at = Date.now(), data = { reply: 1, at, session, row: row.rowKey, revision: revisionOf(row), draft: a!.draft, head, answer };
      // Another answer went nowhere yet, so the host asks before it leaves this page for the chat. Read before the person can clear it.
      const asked = this.reported;
      let delivered = JSON.stringify(data).length <= ITEM_DATA_MAX;
      if (delivered) try {
        await this.deps.host.openSurface(PANEL_SURFACE_ID, { item: { providerId: PANEL_ID, id: `reply-${at}`, title: 'Answer', url: SETUP_GUIDE_URL, data } });
      } catch (error) {
        const code = (error as { code?: unknown } | null)?.code;
        delivered = !NOT_DELIVERED.includes(code);
        // The rail begins by opening its own panel, and the host then gives up an item whose receipt is still on its way ("A newer
        // item replaced this one"), although the rail has it. The code is the same when no panel took the item: either way the page
        // first looks whether the chat opens.
        if (delivered && code !== 'HOST_UNAVAILABLE' && !asked) { this.finish(attempt, 'unsure', message); return; }
      }
      if (delivered) {
        // The rail opens the chat now, which ends this page.
        await new Promise(resolve => setTimeout(resolve, CLOSE_MS));
        // Still here because of another unsent answer: the person chose to stay, so no chat opened, and the rail has said so. Whatever
        // the host said of the hand-over, a second and vaguer statement here would only contradict that one.
        if (asked || this.reported) this.finish(attempt, 'notAdded', null); else this.finish(attempt, 'unsure', message);
        return;
      }
      if (a) a.undelivered = true;
    }
    const copied = this.current(attempt) && await copyText(this.deps.host, message) === 'copied';
    if (this.finish(attempt, copied ? 'copied' : 'uncopied', message) && copied && v.route !== 'copy') env.openSession?.(session);
  }

  /** Rail only: an answer the board handed over. The host delivers it several times. */
  take(item: ReplyItem) {
    if (this.disposed || this.taken.has(item.id)) return;
    this.taken.add(item.id);
    const message = item.head + item.answer, held = this.answers.get(item.row);
    if (held?.state === 'busy') { this.tell('notAdded', message); return; }
    // The same answer again, edited on the board: only its new text counts, beside the words that are not the board's.
    // Any other answer (a board that was opened again starts a new one) leaves what is unsent here in its box.
    const kept = !held || !unsent(held) ? null : held.draft === item.draft ? held.own : held.text, same = kept !== null && answerOf(kept) === item.answer;
    const answer = newAnswer(held?.row ?? null, item.revision, item.answer, same ? kept : null, item.draft), own = same ? null : kept;
    answer.fresh = performance.now();
    this.answers.set(item.row, answer);
    const age = Date.now() - item.at;
    // An old item: this frame was reloaded, and the attempt it belongs to has ended. A second of difference between two frames is not the future.
    if (age > ITEM_MS || age < -1000) { this.close(item.row, answer, 'unsure', own); this.deps.changed(); return; }
    if (this.busy || this.deps.otherBusy()) { this.close(item.row, answer, 'notAdded', own); this.tell('notAdded', message); this.deps.changed(); return; }
    void this.toChat(this.begin(item.row, answer, 'chat', own), item.session, message);
  }

  /** A closed row holds an answer that went nowhere. */
  unsent(rowKey: string) { const a = this.answers.get(rowKey); return !!a && unsent(a); }

  /**
   * Each paint names the task whose box is open at this place, or null. When it left the list of waiting tasks and its answer went
   * nowhere, its row is returned and stays painted.
   */
  kept(rowKey: string | null, place: 'list' | 'map' = 'list'): InboxRowView | null {
    this.open[place] = rowKey;
    for (const [key, a] of this.answers) if (a.gone && !this.isOpen(key) && a.state !== 'busy') this.answers.delete(key);
    this.guard();
    const a = rowKey === null ? undefined : this.answers.get(rowKey);
    return a?.missing && (a.gone || a.state === 'busy' || unsent(a)) ? a.row : null;
  }

  /** The box of this task goes although nobody closed it: a notice offers the words that went nowhere. */
  offer(rowKey: string) {
    const a = this.answers.get(rowKey);
    if (a?.row && unsent(a)) this.tell('notAdded', replyFrame(a.row, this.deps.language()) + answerOf(a.text));
  }

  /** An inbox read that began at `since`. Only a complete one says that a task no longer waits. */
  settle(rows: readonly InboxRowView[], complete: boolean, since = performance.now()) {
    const { fresh } = this;
    this.latest = { rows: new Map(rows.map(row => [row.rowKey, row])), complete, since };
    for (const [key, a] of this.answers) this.reconcile(key, a);
    this.guard();
    // The read itself may have changed nothing, and then nobody else paints.
    if (fresh && !this.fresh) this.deps.changed();
  }

  reveal() { for (const reveal of this.reveals.values()) reveal(); }
  /** Another account or store: its answers end here, and so does a running attempt. */
  retire() { this.attempt = null; this.answers.clear(); this.latest = null; this.guard(); }
  dispose() { this.disposed = true; this.attempt = null; this.reveals.clear(); }
  private isOpen(key: string) { return key === this.open.list || key === this.open.map; }

  private reconcile(key: string, a: Answer) {
    if (!this.latest) return;
    const row = this.latest.rows.get(key);
    a.row = row ?? a.row;
    if (a.fresh !== null && this.latest.since < a.fresh) return;
    a.fresh = null; a.missing = !row;
    // A running attempt reports its own outcome first.
    if (a.state === 'busy') return;
    if (!row) {
      if (!this.latest.complete) return;
      if (a.gone) return;
      if (!this.isOpen(key) || !unsent(a)) { this.answers.delete(key); return; }
      a.gone = true; this.deps.announce(() => replyCopy(this.deps.language()).gone);
      return;
    }
    a.gone = false;
    if (a.revision === revisionOf(row)) return;
    a.revision = revisionOf(row); a.again = false;
    if (!unsent(a)) { this.answers.delete(key); return; }
    a.state = 'typing'; a.note = 'changed';
    if (this.isOpen(key)) this.deps.announce(() => replyCopy(this.deps.language()).changed);
  }

  private begin(key: string, answer: Answer | null, route: ReplyRoute, own: string | null = null): Attempt {
    const attempt: Attempt = { key, account: this.deps.account(), route, answer, own };
    this.attempt = attempt;
    if (answer) { answer.state = 'busy'; this.reconcile(key, answer); }
    this.guard(); this.deps.changed();
    return attempt;
  }
  private current(attempt: Attempt) { return !this.disposed && this.attempt === attempt && this.deps.account() === attempt.account; }

  private async toChat(attempt: Attempt, session: string, message: string) {
    const { host } = this.deps, current = () => this.current(attempt);
    // The rail may be tied to a session without knowing it (after a reload). Then the host names that one, whatever chat opens.
    // Opening the panel as its rail icon does ends the tie.
    await host.openSurface(PANEL_SURFACE_ID).catch(() => {});
    // After a failure nothing is written, even if the chat opens late.
    const opened = current() && await host.openSession(session).then(() => true, () => false);
    // A side panel in its own window has no chat, but its host would still report the draft as added. There the session list never
    // loads, so the chat only counts as visible once this frame lists it. An answer typed here has passed that check already.
    const visibleSession = () => listedSession(session, this.deps.live()) ? this.deps.visibleSession() : null;
    const outcome = opened ? await composeWhenVisible({ host, visibleSession }, session, message, current) : 'refused';
    this.finish(attempt, outcome === 'added' ? 'added' : outcome === 'refused' ? 'notAdded' : 'unsure', message);
  }

  /** Without a `message` there is no notice. False when the attempt ended before: then it says nothing. */
  private finish(attempt: Attempt, outcome: Outcome, message: string | null): boolean {
    if (!this.current(attempt)) { if (this.attempt === attempt) this.retire(); return false; }
    this.attempt = null;
    if (attempt.answer) this.close(attempt.key, attempt.answer, outcome, attempt.own);
    if (outcome === 'added') { this.deps.announce(() => replyCopy(this.deps.language()).added); this.deps.added(); }
    else if (message !== null) this.tell(outcome, message);
    this.guard(); this.deps.changed();
    return true;
  }

  private close(key: string, a: Answer, outcome: Outcome, own: string | null) {
    a.state = outcome === 'notAdded' ? 'typing' : outcome;
    a.note = outcome === 'notAdded' ? 'notAdded' : null;
    if (outcome === 'added' || outcome === 'unsure') a.again = true;
    // The rail held other unsent words for this task: they come back, before the ones that did not arrive.
    if (own !== null) { a.text = outcome === 'added' ? own : `${own}\n\n${a.text}`; a.own = own; a.state = 'typing'; }
    this.reconcile(key, a);
  }

  private tell(outcome: Exclude<Outcome, 'added'>, text: string) {
    const c = replyCopy(this.deps.language());
    const request = outcome === 'copied' ? { kind: 'success' as const, message: c.copied }
      : { kind: outcome === 'unsure' ? 'info' as const : 'error' as const, message: outcome === 'uncopied' ? c.noCopy : c[outcome], copy: { text } };
    void this.deps.host.toast(request).catch(() => {});
  }

  /**
   * The board's leave guard: while an answer is only typed, the host asks before it closes the page. One that is on its way or was
   * handed over does not count, so our own button never asks because of the answer it takes.
   */
  private guard() {
    const answer = this.deps.pageGuard() ? [...this.answers.values()].find(a => a.state === 'typing' && unsent(a)) : undefined;
    if (!answer && !this.reported) return;
    this.reported = !!answer;
    this.deps.host.reportPageDirty(answer ? { dirty: true, reason: replyCopy(this.deps.language()).guard(answer.row?.task.title ?? '') } : { dirty: false });
  }
}
