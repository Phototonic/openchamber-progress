// "Continue in new session" and "Use steps in new session" on the rail: a new chat in the plan's folder with the plan's handoff, or
// the steps of a closed plan, as an unsent draft.
// The host's `compose` always writes into the chat on screen, so the text is only handed over once the host itself
// names the new session as the visible one (docs/ui/summaries-sessions.md, Continue in new session, Steps again).
import type { HostClient } from '@openchamber/sdk';
import { composeDraft, type DraftOutcome } from './compose-draft.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { SETUP_GUIDE_URL } from './setup.ts';

/** The host starts a session from a linked item only. The link is removed again; it opens the setup guide if that fails. */
const LINK = SETUP_GUIDE_URL;
const VISIBLE_MS = 5000, STEP_MS = 50;
/** OpenChamber focuses the message box of a chat it opens and, some 60 ms later, selects all of its text: the next key would replace it. Text added after that ends the selection. */
const SETTLE_MS = 250;

const WORDS = {
  en: { prefix: 'Continue:', failed: 'The new session could not be started.', unknown: 'OpenChamber did not confirm the new session. Check the session list before trying again.',
    notAdded: 'New session started without the handoff. Open the previous session’s menu and choose Insert handoff.',
    stepsPrefix: 'Again:', stepsNotAdded: 'New session started without the steps. Open the earlier plan and choose Copy steps in its More menu.' },
  ru: { prefix: 'Продолжение:', failed: 'Не удалось начать новую сессию.', unknown: 'OpenChamber не подтвердил новую сессию. Проверьте список сессий, прежде чем повторить.',
    notAdded: 'Новая сессия начата без сводки. Откройте меню предыдущей сессии и выберите Insert handoff.',
    stepsPrefix: 'Снова:', stepsNotAdded: 'Новая сессия начата без шагов. Откройте прошлый план и выберите «Копировать шаги» в меню «Ещё».' },
  'zh-CN': { prefix: '继续：', failed: '无法开始新会话。', unknown: 'OpenChamber 未确认新会话。重试前请先检查会话列表。',
    notAdded: '新会话已开始，但未添加交接内容。请打开上一个会话的菜单并选择 Insert handoff。',
    stepsPrefix: '再次：', stepsNotAdded: '新会话已开始，但未添加步骤。请打开旧计划，并在“更多”菜单中选择“复制步骤”。' },
} satisfies Record<InterfaceLanguage, Record<string, string>>;

/**
 * Adds `text` to the message box of session `id`, once, a moment after the host names it as the visible session. When that takes
 * too long, or `current` ends, nothing is written and the draft counts as refused. Never retried. An answer from Needs you
 * goes the same way (needs-you-reply.ts).
 */
export async function composeWhenVisible(deps: { host: Pick<HostClient, 'compose'>; visibleSession(): string | null }, id: string, text: string, current: () => boolean): Promise<DraftOutcome> {
  for (const end = performance.now() + VISIBLE_MS; current() && deps.visibleSession() !== id && performance.now() < end;)
    await new Promise(resolve => setTimeout(resolve, STEP_MS));
  if (current() && deps.visibleSession() === id) await new Promise(resolve => setTimeout(resolve, SETTLE_MS));
  // The person may already be in another chat: its draft is not ours to touch.
  if (!current() || deps.visibleSession() !== id) return 'refused';
  return composeDraft(draft => deps.host.compose({ text: draft, mode: 'append' }), text);
}

export interface ContinueDeps {
  host: Pick<HostClient, 'startSession' | 'sessionUnlink' | 'compose' | 'toast'>;
  /** The session the host shows now, never one this frame is pinned to. */
  visibleSession: () => string | null;
  /** The integration account; another one ends the attempt. */
  account: () => string;
  language: () => InterfaceLanguage;
  changed: () => void;
}

export function createContinueSession(deps: ContinueDeps) {
  let busy = false, disposed = false;
  const tell = (message: string) => { if (!disposed) void deps.host.toast({ kind: 'error', message }).catch(() => {}); };
  return {
    get busy() { return busy; },
    dispose() { disposed = true; },
    /** `text` is fixed at the press, null when the plan has no fitting text; nothing is read again, sent or retried. */
    async start(title: string, text: string | null, kind: 'handoff' | 'steps' = 'handoff'): Promise<void> {
      if (busy || disposed) return;
      const words = WORDS[deps.language()], account = deps.account();
      const prefix = kind === 'steps' ? words.stepsPrefix : words.prefix, notAdded = kind === 'steps' ? words.stepsNotAdded : words.notAdded;
      if (text === null) { tell(words.failed); return; }
      busy = true; deps.changed();
      const current = () => !disposed && deps.account() === account;
      try {
        let id: string | null;
        try {
          id = (await deps.host.startSession({ providerId: 'agent-progress', id: prefix, title, url: LINK, navigation: 'open' })).sessionId;
        } catch (error) {
          const code = (error as { code?: unknown } | null)?.code;
          tell(typeof code === 'string' && code !== 'HOST_TIMEOUT' ? words.failed : words.unknown);
          return;
        }
        if (!id) { tell(words.failed); return; }
        if (await composeWhenVisible(deps, id, text, current) !== 'added') tell(notAdded);
        if (current()) await deps.host.sessionUnlink({ url: LINK, sessionId: id }).catch(() => {});
      } finally { busy = false; if (!disposed) deps.changed(); }
    },
  };
}
