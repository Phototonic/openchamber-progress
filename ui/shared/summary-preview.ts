// The summary preview of one frame: progress update, handoff or steps Markdown of the plan being read, bound to the exact
// reading, revision and capture state it was made from (docs/ui/summaries-sessions.md, Preview and copy).
import type { PlanView, StoreRead } from './model.ts';
import type { DetailResult, DetailSnapshot } from './source.ts';
import { describeDetailFailure, formatHandoff, formatPlanSteps, formatProgressUpdate, formatSummaryOnly } from './summary.ts';
import type { CopyResult } from './clipboard.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { FOCUSABLE } from './focus-targets.ts';
import { matchesSnapshot } from './plan-details.ts';
import type { SummaryView, SummaryMode } from './view-context.ts';

const PREVIEW_EN = {
  loading: 'Loading complete plan…', copying: 'Copying…', copied: 'Markdown copied.',
  copyFailed: 'Clipboard unavailable. Select and copy the preview text below.',
  copyTooLong: 'Too long for this button. Select and copy the preview text below.',
};
const PREVIEW_RU: typeof PREVIEW_EN = {
  loading: 'Загрузка полного плана…', copying: 'Копирование…', copied: 'Markdown скопирован.',
  copyFailed: 'Буфер обмена недоступен. Выделите и скопируйте текст сводки ниже.',
  copyTooLong: 'Текст слишком длинный для этой кнопки. Выделите и скопируйте текст сводки ниже.',
};
const PREVIEW_ZH: typeof PREVIEW_EN = {
  loading: '正在加载完整计划…', copying: '正在复制…', copied: '已复制 Markdown。',
  copyFailed: '剪贴板不可用，请选择并复制下方预览文本。',
  copyTooLong: '文本过长，此按钮无法复制，请选择并复制下方预览文本。',
};
const PREVIEW_COPY: Record<InterfaceLanguage, typeof PREVIEW_EN> = { en: PREVIEW_EN, ru: PREVIEW_RU, 'zh-CN': PREVIEW_ZH };
const COPY_STATE = { idle: null, copying: 'copying', copied: 'copied', 'too-long': 'copyTooLong', refused: 'copyFailed' } as const;

const FORMAT = { progress: formatProgressUpdate, handoff: formatHandoff, steps: formatPlanSteps } satisfies Record<SummaryMode, unknown>;

/** `selection`: the reading a preview belongs to. `key`: that reading at one plan revision, detail generation and capture state. */
export type PreviewBinding = { selection: string; key: string; plan: PlanView };
/** What the summary previews need to know of the frame, and what they tell it. */
interface SummaryPreviewDeps {
  /** What a preview of `p`, or of the plan now read in full, is bound to; null when it has no summary. */
  binding: (p?: PlanView) => PreviewBinding | null;
  read: () => StoreRead | null;
  language: () => InterfaceLanguage;
  settled: (p: PlanView) => { result: DetailResult; historical?: DetailSnapshot } | null;
  /** Another plan was selected: reads for the one before it must not land or hold the queue. */
  retireReads: () => void;
  /** The reader asked for the complete plan again. */
  reload: (p: PlanView) => void;
  /** The reader acted: paint now. */
  repaint: () => void;
  copyText: (text: string) => Promise<CopyResult>;
  announce: (text: () => string, current: () => boolean) => void;
}

/** The Markdown preview of the selected plan: what it shows, what it is bound to, and copying it. */
export function createSummaryPreview(deps: SummaryPreviewDeps) {
  type Preview = Omit<NonNullable<SummaryView['preview']>, 'status'> & { binding: PreviewBinding; opener: string; language: InterfaceLanguage; copyState: 'idle' | 'copying' | CopyResult; result?: DetailResult; historical?: DetailSnapshot; summaryOnly?: boolean };
  let preview: Preview | null = null;
  let previewGeneration = 0;
  let previewScopeKey: string | null = null;
  let previewSelection: string | null = null;
  let previewFocus: { selection: string; hook: string; generation?: number } | null = null;
  // A disabled replacement loses focus to body. Recover only that gap, and only
  // while this frame still owns focus.
  const canReturnCopyFocus = () => (document.hasFocus?.() ?? true) &&
    (!document.activeElement || document.activeElement === document.body || (document.activeElement as HTMLElement).dataset?.testid === 'summary-copy');

  function fresh(binding: PreviewBinding, mode: SummaryMode, opener = 'plan-actions'): Preview {
    const locale = deps.language();
    return { binding, mode, opener, language: locale, generation: ++previewGeneration, text: null, message: PREVIEW_COPY[locale].loading, canRetry: false, canSummaryOnly: false, copying: false, copyState: 'idle' };
  }
  /** Synchronous retirement also covers two selection changes before the next paint. */
  function reconcile() {
    let binding = deps.binding();
    if ((binding?.selection ?? null) !== previewSelection) {
      // An obsolete selected-plan read must not hold the next selection behind its queue,
      // nor issue more continuation pages when a held reply is released.
      if (previewSelection !== null) { deps.retireReads(); binding = deps.binding(); }
      previewSelection = binding?.selection ?? null;
    }
    if ((binding?.key ?? null) !== previewScopeKey) { previewScopeKey = binding?.key ?? null; previewGeneration++; }
    if (!preview) return;
    if (!binding || binding.selection !== preview.binding.selection) { preview = null; previewFocus = null; previewGeneration++; }
    else if (binding.key !== preview.binding.key) preview = fresh(binding, preview.mode, preview.opener);
  }
  /** Before each paint: adopts the detail this preview waited for, and the current language. */
  function prepare() {
    reconcile();
    let bound = preview;
    if (!bound) return;
    const locale = deps.language();
    if (bound.language !== locale) {
      const r = bound.result;
      const text = bound.summaryOnly && bound.historical && r && !r.ok ? formatSummaryOnly(bound.historical, r.cause, locale)
        : r?.ok && r.snapshot && matchesSnapshot(deps.read(), r.snapshot, bound.binding.plan) ? FORMAT[bound.mode](r, locale) : null;
      const message = !r ? PREVIEW_COPY[locale].loading : !r.ok ? describeDetailFailure(r.cause, locale) : text === null ? describeDetailFailure({ kind: 'identity-contract' }, locale) : '';
      preview = bound = { ...bound, language: locale, text, message, generation: ++previewGeneration, copying: false, copyState: 'idle' };
    }
    const p = bound.binding.plan;
    const settled = deps.settled(p);
    if (!settled || settled.result === bound.result) return;
    const r = settled.result;
    // A complete read ahead of the list waits for the list, without another read per paint.
    if (r.ok && (r.plan.revision !== p.revision || (r.plan.cleanup?.revision ?? 0) !== (p.cleanup?.revision ?? 0))) return;
    if (deps.binding()?.key !== bound.binding.key) return;
    // An explicit historical choice stays selectable through further background failures.
    // User actions and binding changes create a fresh preview; a complete read replaces it.
    if (bound.summaryOnly && !r.ok) return;
    const valid = settled.historical && matchesSnapshot(deps.read(), settled.historical, p) ? settled.historical : undefined;
    const text = r.ok && r.snapshot && matchesSnapshot(deps.read(), r.snapshot, p) ? FORMAT[bound.mode](r, locale) : null;
    const refreshed = { result: r, historical: valid, text, summaryOnly: false,
      message: r.ok ? (text === null ? describeDetailFailure({ kind: 'identity-contract' }, locale) : '') : describeDetailFailure(r.cause, locale), canRetry: text === null, canSummaryOnly: !r.ok && !!valid };
    // A same-binding poll may replace the detail (e.g. confirm its delegation token)
    // without changing the Markdown. Keep the copy callback and selection's generation.
    if (text !== null && text === bound.text) Object.assign(bound, refreshed);
    else preview = { ...bound, ...refreshed, generation: ++previewGeneration, copying: false, copyState: 'idle' };
  }
  function view(p: PlanView): SummaryView | null {
    reconcile();
    const binding = deps.binding(p);
    if (!binding) return null;
    const bound = preview;
    const generation = previewGeneration;
    const current = () => generation === previewGeneration && deps.binding()?.key === binding.key;
    const active = () => current() && !!bound && preview === bound;
    const shown = bound?.binding.key === binding.key ? bound : null;
    const text = shown?.text ?? null;
    const copy = PREVIEW_COPY[deps.language()];
    const said = COPY_STATE[shown?.copyState ?? 'idle'], status = said ? copy[said] : '';
    return {
      preview: shown ? { generation: shown.generation, mode: shown.mode, text, message: shown.message, canRetry: shown.canRetry, canSummaryOnly: shown.canSummaryOnly, copying: shown.copying, status } : null,
      open: (mode, opener) => {
        if (!current()) return false;
        preview = fresh(binding, mode, opener); deps.repaint();
        return true;
      },
      retire: () => {
        if (!active()) return;
        preview = null; previewGeneration++;
      },
      close: () => {
        if (!active()) return;
        previewFocus = { selection: binding.selection, hook: bound!.opener };
        preview = null; previewGeneration++; deps.repaint();
      },
      retry: () => {
        if (!active() || !bound!.canRetry) return;
        // Reuse the existing detail queue; preserve only its validated historical summary.
        preview = fresh(binding, bound!.mode, bound!.opener); deps.reload(p);
      },
      summaryOnly: () => {
        if (!active() || !bound!.canSummaryOnly || !bound!.historical || !bound!.result || bound!.result.ok || !matchesSnapshot(deps.read(), bound!.historical, p)) return;
        preview = { ...bound!, generation: ++previewGeneration, text: formatSummaryOnly(bound!.historical, bound!.result.cause, bound!.language), summaryOnly: true, canSummaryOnly: false, copyState: 'idle' };
        deps.repaint();
      },
      copy: () => {
        // The user click authorizes exactly this immutable displayed string, never a later read.
        if (!active() || text === null || bound!.copying) return;
        bound!.copying = true; bound!.copyState = 'copying'; deps.repaint();
        void deps.copyText(text).then(result => {
          if (!active()) return; // an OS write cannot be revoked; its retired feedback can be discarded
          bound!.copying = false;
          bound!.copyState = result;
          deps.announce(() => copy[COPY_STATE[result]], active);
          if (canReturnCopyFocus()) previewFocus = { selection: binding.selection, hook: 'summary-copy', generation: bound!.generation };
          deps.repaint();
        });
      },
    };
  }

  return {
    reconcile, prepare, view,
    /** The detail reads were retired: an open preview waits for a new one. */
    renew() { if (preview) preview = fresh(preview.binding, preview.mode, preview.opener); },
    /** Whether a painted preview text is the current one, so its selection can be carried over. */
    shows: (generation: string | undefined) => !!preview && generation === String(preview.generation),
    /** Gives back the focus a closed preview or a finished copy left without a place, once. */
    applyFocus(root: HTMLElement) {
      if (!previewFocus) return;
      const copyCurrent = previewFocus.generation === undefined || (preview?.generation === previewFocus.generation && canReturnCopyFocus());
      if (copyCurrent && deps.binding()?.selection === previewFocus.selection) {
        const owner = root.querySelector<HTMLElement>(`[data-testid="${previewFocus.hook}"]`);
        (owner?.matches(FOCUSABLE) ? owner : owner?.querySelector<HTMLElement>('button'))?.focus({ preventScroll: true });
      }
      previewFocus = null;
    },
    dispose() { preview = null; previewFocus = null; previewGeneration++; },
  };
}
