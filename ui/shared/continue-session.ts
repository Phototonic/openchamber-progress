// "Continue in new session" on the rail: a new chat in the plan's folder with the plan's handoff as an unsent draft.
// The host's `compose` always writes into the chat on screen, so the text is only handed over once the host itself
// names the new session as the visible one (docs/ui/summaries-sessions.md, Continue in new session).
import type { HostClient } from '@openchamber/sdk';
import type { InterfaceLanguage } from './i18n.ts';
import { SETUP_GUIDE_URL } from './setup.ts';

/** The host starts a session from a linked item only. The link is removed again; it opens the setup guide if that fails. */
const LINK = SETUP_GUIDE_URL;
const VISIBLE_MS = 5000, STEP_MS = 50;

const WORDS = {
  en: { prefix: 'Continue:', failed: 'The new session could not be started.', unknown: 'OpenChamber did not confirm the new session. Check the session list before trying again.',
    notAdded: 'New session started without the handoff. Open the previous session’s menu and choose Insert handoff.' },
  ru: { prefix: 'Продолжение:', failed: 'Не удалось начать новую сессию.', unknown: 'OpenChamber не подтвердил новую сессию. Проверьте список сессий, прежде чем повторить.',
    notAdded: 'Новая сессия начата без сводки. Откройте меню предыдущей сессии и выберите Insert handoff.' },
  'zh-CN': { prefix: '继续：', failed: '无法开始新会话。', unknown: 'OpenChamber 未确认新会话。重试前请先检查会话列表。',
    notAdded: '新会话已开始，但未添加交接内容。请打开上一个会话的菜单并选择 Insert handoff。' },
} satisfies Record<InterfaceLanguage, Record<string, string>>;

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
    async start(title: string, text: string | null): Promise<void> {
      if (busy || disposed) return;
      const words = WORDS[deps.language()], account = deps.account();
      if (text === null) { tell(words.failed); return; }
      busy = true; deps.changed();
      const current = () => !disposed && deps.account() === account;
      try {
        let id: string | null;
        try {
          id = (await deps.host.startSession({ providerId: 'agent-progress', id: words.prefix, title, url: LINK, navigation: 'open' })).sessionId;
        } catch (error) {
          const code = (error as { code?: unknown } | null)?.code;
          tell(typeof code === 'string' && code !== 'HOST_TIMEOUT' ? words.failed : words.unknown);
          return;
        }
        if (!id) { tell(words.failed); return; }
        for (const end = performance.now() + VISIBLE_MS; current() && deps.visibleSession() !== id && performance.now() < end;)
          await new Promise(resolve => setTimeout(resolve, STEP_MS));
        // The person may already be in another chat: its draft is not ours to touch.
        if (!current() || deps.visibleSession() !== id) tell(words.notAdded);
        else await deps.host.compose({ text, mode: 'append' }).catch(() => tell(words.notAdded));
        if (current()) await deps.host.sessionUnlink({ url: LINK, sessionId: id }).catch(() => {});
      } finally { busy = false; if (!disposed) deps.changed(); }
    },
  };
}
