// A row of draft buttons, as the OpenSpec and the Beads views paint it: activating one hands a fixed sentence to the frame's
// `composeDraft`, which appends it to the active chat's composer. Nothing is sent, started or written.
//
// The caller builds the sentences and says which row is shown. This module holds what came of the last one, shows it under
// the row and says it once through the frame's status line: added, not added with the same text to copy, or not known. It
// never tries again by itself.
import { button, el, PHONE_LAYOUT_HOOKS, testid } from './components.ts';
import type { CopyResult } from './clipboard.ts';
import type { InterfaceLanguage } from './i18n.ts';

/** What happened to a draft the reader asked for. The only host call the views can cause is compose in append mode. */
export type DraftOutcome = 'added' | 'refused' | 'uncertain';

/** Asks the host once. A refusal the host answered is a refusal; no answer in time, or anything else, is not known. */
export async function composeDraft(compose: (text: string) => Promise<void>, text: string): Promise<DraftOutcome> {
  try { await compose(text); return 'added'; } catch (error) {
    const code = (error as { code?: unknown } | null)?.code;
    return typeof code === 'string' && code !== 'HOST_TIMEOUT' ? 'refused' : 'uncertain';
  }
}

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const composeDraftStrings = {
  draftHint: t('Adds a draft to the active chat. Nothing is sent.', 'Добавляет черновик в текущий чат. Ничего не отправляется.', '向当前聊天添加草稿，不会发送。'),
  draftAdded: t('Draft added to the active chat. It was not sent.', 'Черновик добавлен в текущий чат и не отправлен.', '草稿已添加到当前聊天，尚未发送。'),
  draftFailed: t('The draft could not be added because no chat is open. Copy it instead:', 'Не удалось добавить черновик: нет открытого чата. Скопируйте его:', '没有打开的聊天，无法添加草稿。可复制以下文本：'),
  draftUncertain: t('It is not clear whether the draft was added. Check the active chat before trying again.', 'Неясно, добавлен ли черновик. Проверьте текущий чат, прежде чем повторять.', '无法确定草稿是否已添加。请先检查当前聊天，再决定是否重试。'),
  copy: t('Copy', 'Копировать', '复制'),
  copied: t('Copied.', 'Скопировано.', '已复制。'),
  copyFailed: t('Clipboard unavailable. Select and copy the text above.', 'Буфер обмена недоступен. Выделите и скопируйте текст выше.', '剪贴板不可用，请选择并复制上方文本。'),
} as const;
const say = (key: keyof typeof composeDraftStrings, locale: InterfaceLanguage) => composeDraftStrings[key][locale];

/** What a row needs of its reading: the frame's status line and the two ways to the host, a draft and, after a refusal, its copy. */
export interface DraftCalls { announce(text: string): void; composeDraft(text: string): Promise<DraftOutcome>; copyText(text: string): Promise<CopyResult> }
export interface DraftButton {
  id: string; label: string;
  /** Exactly what the host is given. */
  text: string;
  /** The one main action of its view. */
  main?: boolean;
  /** The id of a line that says more about this button. */
  describedBy?: string;
}

interface Held {
  key: string;
  /** Exactly the text handed to the host: the copy fallback shows this, never a rebuilt one. */
  text: string;
  outcome: 'pending' | DraftOutcome;
  copy: 'idle' | 'pending' | 'copied' | 'failed';
  /** The frame's status line, and the language the draft was asked in: each outcome is said there once. */
  announce: (text: string) => void; copyText: DraftCalls['copyText']; locale: InterfaceLanguage;
}
interface Mounted { key: string; locale: InterfaceLanguage; box: HTMLElement; result: HTMLElement; buttons: HTMLButtonElement[] }

let ids = 0;
/** An element id of a drafts row: what describes a button is named by it. */
export const draftElementId = (part: string) => `ap-draft-${part}-${++ids}`;
const outcomeText = (outcome: Held['outcome'] | undefined, locale: InterfaceLanguage) =>
  outcome === 'added' ? say('draftAdded', locale) : outcome === 'refused' ? say('draftFailed', locale) : outcome === 'uncertain' ? say('draftUncertain', locale) : '';

/**
 * One place where drafts are offered. The frame repaints from scratch, so the result of a draft lives here, keyed by the row
 * it belongs to, and the row painted last is patched in place when the host answers.
 */
export class DraftRow {
  private readonly prefix: string;
  private held: Held | null = null;
  private mounted: Mounted | null = null;
  /** `prefix` starts the test ids. */
  constructor(prefix: string) { this.prefix = prefix; }

  /** The row for `key` (what the drafts are about) into `box`, followed by its result, or with the result in `under`. A result of another key is dropped. */
  render(box: HTMLElement, key: string, locale: InterfaceLanguage, calls: DraftCalls, actions: readonly DraftButton[], under: HTMLElement = box): void {
    const hint = el('span', 'ap-sr', say('draftHint', locale));
    hint.id = draftElementId('hint');
    const row = testid(el('div', 'ap-row ap-draft-row'), `${this.prefix}-row`), buttons: HTMLButtonElement[] = [];
    for (const action of actions) {
      const b = button(row, action.id, action.label, () => this.activate(calls, key, locale, action.text), action.main ? 'default' : 'outline').querySelector('button');
      if (!b) continue;
      b.dataset.size = 'sm';
      b.setAttribute('aria-describedby', [hint.id, action.describedBy].filter(Boolean).join(' '));
      b.title = say('draftHint', locale);
      buttons.push(b);
    }
    const result = testid(el('div', 'ap-draft-result'), `${this.prefix}-result`), held = this.heldFor(key);
    this.paintResult(result, held, locale);
    box.classList.add('ap-drafts');
    box.append(row, hint);
    under.append(result);
    this.mounted = { key, locale, box, result, buttons };
    if (held?.outcome === 'pending') setBusy(this.mounted, true);
  }
  /** No row is painted now; what was asked for stands until another row is, or `forget`. */
  unmount(): void { this.mounted = null; }
  /** An answer still on its way paints and says nothing. */
  forget(): void { this.held = null; this.mounted = null; }

  private heldFor(key: string): Held | null {
    if (this.held && this.held.key !== key) this.held = null;
    return this.held;
  }
  private live(held: Held): Mounted | null { const m = this.mounted; return m && m.key === held.key && m.box.isConnected ? m : null; }

  private activate(calls: DraftCalls, key: string, locale: InterfaceLanguage, text: string): void {
    // One draft at a time per row; an answer that is not known is never followed by another call on its own.
    if (this.heldFor(key)?.outcome === 'pending') return;
    const h: Held = this.held = { key, text, outcome: 'pending', copy: 'idle', announce: calls.announce, copyText: calls.copyText, locale };
    const m = this.live(h);
    if (m) { this.paintResult(m.result, h, m.locale); setBusy(m, true); }
    let answer: Promise<DraftOutcome>;
    try { answer = calls.composeDraft(text); } catch { answer = Promise.resolve('uncertain'); }
    void answer.then(outcome => outcome, () => 'uncertain' as const).then(outcome => {
      if (this.held !== h) return;
      h.outcome = outcome;
      const at = this.live(h);
      if (at) { this.paintResult(at.result, h, at.locale); setBusy(at, false); }
      // The one place a result is said to assistive technology: when it happens. Paints only show it.
      h.announce(outcomeText(outcome, at?.locale ?? h.locale));
    });
  }

  private copyDraft(h: Held): void {
    if (h.copy === 'pending' || this.held !== h) return;
    h.copy = 'pending';
    const finish = (ok: boolean) => {
      if (this.held !== h) return;
      h.copy = ok ? 'copied' : 'failed';
      const m = this.live(h);
      h.announce(say(ok ? 'copied' : 'copyFailed', m?.locale ?? h.locale));
      if (!m) return;
      // Only the status text changes, in place: the Copy button keeps focus, or on failure the text takes it, selected.
      const status = m.result.querySelector<HTMLElement>(`[data-testid="${this.prefix}-copy-status"]`);
      if (status) status.textContent = say(ok ? 'copied' : 'copyFailed', m.locale);
      if (!ok) {
        const area = m.result.querySelector<HTMLTextAreaElement>('textarea');
        area?.focus(); area?.select();
      }
    };
    void h.copyText(h.text).then(result => finish(result === 'copied'));
  }

  /** One visible notice, and with a refusal the same text and Copy. The notice node is kept so it changes in place. */
  private paintResult(region: HTMLElement, h: Held | null, locale: InterfaceLanguage): void {
    let notice = region.querySelector<HTMLElement>(`[data-testid="${this.prefix}-notice"]`);
    if (!notice) {
      notice = testid(el('p', 'ap-note ap-draft-notice'), `${this.prefix}-notice`);
      notice.id = draftElementId('notice');
      region.append(notice);
    }
    for (const child of [...region.children]) if (child !== notice) child.remove();
    const outcome = h?.outcome;
    const shown = outcomeText(outcome, locale);
    if (notice.textContent !== shown) notice.textContent = shown;
    region.dataset.state = outcome ?? 'none';
    if (!h || outcome !== 'refused') return;
    const area = testid(el('textarea', 'ap-summary-text ap-draft-text'), `${this.prefix}-text`);
    // The whole sentence shows: the box takes its content's height where the browser can, else a line per 28 characters,
    // what a 320 px rail fits.
    area.readOnly = true; area.value = h.text; area.rows = Math.min(10, Math.max(3, Math.ceil(h.text.length / 28))); area.spellcheck = false;
    area.setAttribute('aria-labelledby', notice.id);
    const row = el('div', 'ap-row ap-draft-copy');
    button(row, `${this.prefix}-copy`, say('copy', locale), () => this.copyDraft(h), 'outline');
    const status = testid(el('span', 'ap-note ap-draft-copied'), `${this.prefix}-copy-status`);
    status.textContent = h.copy === 'copied' ? say('copied', locale) : h.copy === 'failed' ? say('copyFailed', locale) : '';
    row.append(status);
    region.append(area, row);
  }
}

function setBusy(m: Mounted, busy: boolean): void {
  if (busy) m.box.setAttribute('aria-busy', 'true'); else m.box.removeAttribute('aria-busy');
  for (const b of m.buttons) { if (busy) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled'); }
}

// One wrapping row of buttons, the result and its copy text under it. 44 px targets on a coarse pointer.
const coarse = (prefix: string) => `${prefix} .ap-drafts .oc-sdk-btn{min-height:44px;min-width:44px}`;
export const COMPOSE_DRAFT_CSS = `
.ap-drafts{display:flex;flex-direction:column;align-items:stretch;gap:6px;min-width:0}
.ap-drafts>p,.ap-draft-result>p{margin:0}
.ap-draft-row{gap:8px}
.ap-draft-result{display:flex;flex-direction:column;gap:6px;min-width:0}
.ap-draft-result[data-state="none"],.ap-draft-result[data-state="pending"]{margin-top:-6px}
.ap-draft-result>.ap-draft-notice{color:var(--oc-fg)}
.ap-draft-notice,.ap-draft-why{overflow-wrap:anywhere}
.ap-draft-text{box-sizing:border-box;resize:none;field-sizing:content;min-height:0}
.ap-draft-copy{gap:8px}
@media(pointer:coarse){${coarse(`html:not([${PHONE_LAYOUT_HOOKS.pointer}="fine"])`)}}
${coarse(`html[${PHONE_LAYOUT_HOOKS.pointer}="coarse"]`)}
`;
