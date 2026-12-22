// The reader's place across paints of one frame: focus, scroll, disclosures, typed values, text selections and the
// task-reading state (docs/ui.md, Controller › Repaint and Task view › Restoration).
import { retireReadingUi } from './components.ts';
import type { ReadingState } from './model.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { anchorOf, applyAnchor, COMPLETE_TASKS, coverageFocus, coverageLanding, emptyFocus, FOCUSABLE, focusKey, focusOwner, LIST_FILTER, logicalOf, READING, restoreLogical, TASKS_HEADING, type Anchor, type FocusKey, type Logical } from './focus-targets.ts';
import type { ReadingView } from './app.ts';

/** What reading continuity needs to know of the frame, and what it tells it. */
interface ReadingContinuityDeps {
  /** The frame's element; each paint replaces what it contains. */
  root: HTMLElement;
  language: () => InterfaceLanguage;
  /** Whether a painted summary text is still the current one. */
  previewShown: (generation: string | undefined) => boolean;
  /** Same-reading landing when a previously focused surface control disappears. */
  missingFocus?: (painted: HTMLElement, id: string) => HTMLElement | null;
  /** The reader changed the task view: paint now. */
  repaint: () => void;
}

/**
 * Keeps the reader's place while paints replace the page: focus, scroll, open disclosures, typed values and text selections,
 * and the task-reading state of the plan being read. Each paint calls `capture` and then the restoring steps in order.
 */
export function createReadingContinuity(deps: ReadingContinuityDeps) {
  const root = deps.root;
  let disposed = false;
  // An unfocused document can still remember its former active control. Calling
  // focus() there would take focus from the host/sibling frame, so retain only a
  // target in the current paint until this frame genuinely regains focus.
  let deferredFocus: HTMLElement | null = null;
  const returnFocus = () => {
    if (!emptyFocus(document.activeElement)) { deferredFocus = null; return; }
    // Window focus can precede focusin on the control the user actually chose.
    queueMicrotask(() => {
      if (disposed || !(document.hasFocus?.() ?? true)) return;
      const target = deferredFocus;
      deferredFocus = null;
      if (target?.isConnected && root.contains(target) && emptyFocus(document.activeElement)) target.focus({ preventScroll: true });
    });
  };
  const focusReturn = new AbortController();
  document.addEventListener('focusin', returnFocus, { signal: focusReturn.signal });

  /** `parked`/`parkedControl`: a task row or a task-view control whose focus waits at Tasks during a loading paint. */
  type Reading = { key: string; plan: string; state: ReadingState; open: Map<string, boolean>; anchor: Anchor | null; parked: Logical | null; parkedControl: FocusKey | null; then: ((root: HTMLElement) => void)[];
    positionId?: string; pagePositions?: Map<string, number>; documentPosition?: { key: string; top: number };
  };
  /**
   * Task-reading state of the current reading identity (ViewSpec.reading). Replaced, never carried
   * over, when the identity changes; cleared with the caches on authority resets and disposal.
   */
  let reading: Reading | null = null;
  /** The reading the current DOM was painted under: only its own paint is harvested. */
  let paintedReading: Reading | null = null;
  function view(): ReadingView | null {
    const bound = reading;
    if (!bound) return null;
    const live = () => !disposed && reading === bound;
    return {
      ...bound.state,
      current: () => (live() ? bound.state : null),
      set: (patch, then) => {
        if (!live()) return;
        bound.state = { ...bound.state, ...patch };
        if (then) bound.then.push(then);
        deps.repaint();
      },
      remember: (patch) => { if (live()) bound.state = { ...bound.state, ...patch }; },
    };
  }

  // A detail refresh may paint a loading gap before rebuilding the same task preview.
  let taskSelection: { reading: Reading | null; item: string | undefined; generation: string | undefined; value: string; start: number; end: number; direction: 'forward' | 'backward' | 'none'; top: number } | null = null;
  let scrolls = new Map<string, { top: number; beforeGap: number }>();

  /**
   * Records the painted state before it is replaced. `sameContext`: the host context and store are those of the last
   * paint, so a focus waiting for this frame to regain it still counts.
   */
  function capture(sameContext: boolean) {
    const ownsFocus = document.hasFocus?.() ?? true;
    const previousFocus = ownsFocus ? document.activeElement : null;
    const active = !ownsFocus && !sameContext ? null : deferredFocus && emptyFocus(document.activeElement) ? deferredFocus : document.activeElement as HTMLElement | null;
    const focus = focusKey(root, active);
    const coverage = coverageFocus(root, active);
    deferredFocus = null;
    const giveFocus = (target: HTMLElement) => {
      if (ownsFocus) target.focus({ preventScroll: true });
      else deferredFocus = target;
    };
    const supportText = root.querySelector<HTMLTextAreaElement>('[data-testid="reporting-support-preview"]');
    const supportSelection = supportText ? {value:supportText.value,observation:supportText.dataset.observation,start:supportText.selectionStart,end:supportText.selectionEnd,direction:supportText.selectionDirection,top:supportText.scrollTop} : null;
    const oldText = root.querySelector<HTMLTextAreaElement>('[data-testid="summary-text"]');
    const textSelection = oldText && deps.previewShown(oldText.dataset.generation) ? { start: oldText.selectionStart, end: oldText.selectionEnd, direction: oldText.selectionDirection, top: oldText.scrollTop } : null;
    const taskText = root.querySelector<HTMLTextAreaElement>('textarea[data-task-copy-generation]');
    if (taskText) taskSelection = { reading: paintedReading, item: taskText.dataset.testid, generation: taskText.dataset.taskCopyGeneration, value: taskText.value, start: taskText.selectionStart, end: taskText.selectionEnd, direction: taskText.selectionDirection, top: taskText.scrollTop };
    // Plan-reading disclosures, logical focus and anchor belong to the reading they were painted
    // under; a loading paint without the task list keeps what an earlier paint recorded.
    let logical: Logical | null = null;
    let onFallback = false;
    /** Focus on a task-view or readiness control (outside the task list) of the plan being read. */
    let taskControl = false;
    const oldArticle = root.querySelector<HTMLElement>(READING);
    if (reading && paintedReading === reading && oldArticle) {
      for (const d of oldArticle.querySelectorAll<HTMLDetailsElement>('details[data-testid]')) reading.open.set(d.dataset.testid!, d.open);
      const list = oldArticle.querySelector('ul.ap-items');
      // A painted list is authoritative about what is in view; only a loading paint keeps an earlier
      // anchor. With no task row in view (reading Readiness above them), keep the page offset itself.
      if (list) { const top = document.scrollingElement?.scrollTop ?? 0; reading.anchor = anchorOf(list) ?? (top ? { scroll: top } : null); logical = active ? logicalOf(active, list) : null; }
      onFallback = !!active?.matches(TASKS_HEADING) && oldArticle.contains(active);
      // Readiness (Needs you) controls exist only with complete detail too, so they park the same way.
      taskControl = !logical && !onFallback && !!active?.closest('.ap-tasks,[data-testid="focus-controls"],[data-testid="readiness"]') && oldArticle.contains(active);
      if (active && !onFallback) { reading.parked = null; reading.parkedControl = null; }
    }
    const open = new Map([...root.querySelectorAll<HTMLDetailsElement>('details[data-testid]')].filter((d) => !d.closest(READING)).map((d) => [d.dataset.testid!, d.open]));
    // A shortened paint can clamp the scroll offset. Keep the last full offset only
    // while the same keyed region is still at that bottom, not after the reader moves away.
    const previousScrolls = scrolls;
    scrolls = new Map([...root.querySelectorAll<HTMLElement>('[data-scroll-key]')].map((n) => {
      const key = n.dataset.scrollKey!, top = n.scrollTop;
      const held = n.hasAttribute('data-scroll-transient') && top >= n.scrollHeight - n.clientHeight - 1;
      const beforeGap = held ? Math.max(top, previousScrolls.get(key)?.beforeGap ?? top) : top;
      return [key, { top, beforeGap }];
    }));
    const pageScroll = document.scrollingElement?.scrollTop ?? 0;
    const oldMode = root.querySelector<HTMLElement>('[data-reading-mode]')?.dataset.readingMode;
    if (reading && oldMode && oldMode !== 'history' && (oldMode !== 'progress' || oldArticle?.querySelector(COMPLETE_TASKS))) {
      (reading.pagePositions ??= new Map()).set(oldMode, pageScroll);
      const capture = root.querySelector<HTMLElement>('.ap-document-view [data-testid="document-text"]');
      if (oldMode === 'document' && capture?.dataset.scrollKey) reading.documentPosition = { key: capture.dataset.scrollKey, top: capture.scrollTop };
    }
    const values = new Map([...root.querySelectorAll<HTMLInputElement>('input[data-keep]')].map((n) => [n.dataset.keep!, n.value]));

    let sameReading = false, samePosition = false;
    let readingFollowUps: Reading['then'] = [];
    let article: HTMLElement | null = null, list: HTMLElement | null = null, complete = false;
    let nextMode: string | undefined;
    return {
      active, previousFocus, focus, pageScroll,
      /** The new paint shows the reading the last one did. */
      get sameReading() { return sameReading; },
      /** The new paint shows complete task detail. */
      get complete() { return complete; },
      /** The reading this paint shows; true when it is not the one shown before, whose state is gone then. */
      open(target: { key: string; plan: string } | null) {
        sameReading = reading !== null && reading.key === (target?.key ?? null);
        if (sameReading) return false;
        if (reading || target) retireReadingUi();
        reading = target ? { key: target.key, plan: target.plan, state: { status: 'all', participant: { kind: 'all' }, cursor: { working: null, blocked: null }, state: null, order: 'attention', doneOpen: false, skippedOpen: false }, open: new Map(), anchor: null, parked: null, parkedControl: null, then: [] } : null;
        return true;
      },
      /** `positionId`: what the page offsets belong to within a reading; another capture or archive state starts at the top. */
      position(positionId: string | undefined) {
        samePosition = sameReading && reading?.positionId === positionId;
        if (reading && !samePosition) {
          reading.positionId = positionId;
          reading.anchor = null; reading.pagePositions = undefined; reading.documentPosition = undefined;
        }
        // Only take follow-ups whose state is reflected in this paint. A reveal requested
        // by afterPaint can clear filters, but its callback must wait for the next List.
        readingFollowUps = reading?.then.splice(0) ?? [];
      },
      /** Disclosures and typed values, before the new content is attached. `translating`: only the language changed. */
      restoreContent(painted: HTMLElement, translating: boolean) {
        article = reading ? painted.querySelector<HTMLElement>(READING) : null;
        list = article?.querySelector<HTMLElement>('ul.ap-items') ?? null;
        complete = !!article?.querySelector(COMPLETE_TASKS);
        nextMode = painted.dataset.readingMode ?? painted.querySelector<HTMLElement>('[data-reading-mode]')?.dataset.readingMode;
        for (const d of painted.querySelectorAll<HTMLDetailsElement>('details[data-testid]')) {
          const was = d.closest(READING) ? reading?.open.get(d.dataset.testid!) : open.get(d.dataset.testid!);
          if (was !== undefined && was !== d.open) {
            if (translating && d.classList.contains('ap-doc')) d.dataset.languageRestore = 'true';
            d.open = was; d.dispatchEvent(new Event('toggle'));
          }
        }
        // Complete detail (even with no task rows) is authoritative about which disclosures still exist.
        if (reading && complete) {
          const present = new Set([...article!.querySelectorAll<HTMLElement>('details[data-testid]')].map((d) => d.dataset.testid!));
          for (const id of reading.open.keys()) if (!present.has(id)) reading.open.delete(id);
          // Done and Skipped folds use reading state, not the ID-keyed disclosure cache.
          if (!list) reading.state = { ...reading.state, doneOpen: false, skippedOpen: false };
        }
        for (const n of painted.querySelectorAll<HTMLInputElement>('input[data-keep]')) {
          const v = values.get(n.dataset.keep!);
          if (v !== undefined && n.value !== v && !n.dataset.fixed) n.value = v;
        }
      },
      restoreScroll(painted: HTMLElement) {
        for (const n of painted.querySelectorAll<HTMLElement>('[data-scroll-key]')) {
          const position = samePosition ? reading?.documentPosition : undefined;
          const scroll = scrolls.get(n.dataset.scrollKey!);
          const top = n.closest('.ap-document-view') ? (position?.key === n.dataset.scrollKey ? position?.top : undefined)
            : n.hasAttribute('data-scroll-transient') ? scroll?.top : scroll?.beforeGap;
          if (top) n.scrollTop = top;
        }
        if (document.scrollingElement) {
          // Keep ordinary repaint scroll; changing views resumes only the current reading's actual positions.
          document.scrollingElement.scrollTop = nextMode && (!samePosition || oldMode !== nextMode)
            ? (samePosition ? reading?.pagePositions?.get(nextMode) ?? 0 : 0) : pageScroll;
        }
      },
      restoreFocus(painted: HTMLElement) {
        // Logical task focus: restored without scrolling, parked at Tasks across a loading gap and
        // brought back only while focus is still parked there.
        let restored = false;
        let back = focus;
        /** Where a parked control goes when its entry is gone from the complete paint: this paint's Tasks heading. */
        let backFallback: HTMLElement | null = null;
        if (sameReading && reading && article) {
          const want = logical ?? (onFallback ? reading.parked : null);
          const toTasks = () => { restored = true; const target = article!.querySelector<HTMLElement>(TASKS_HEADING); if (target) giveFocus(target); };
          if (!complete) {
            // Loading or failed: task rows and controls are absent; the List filter is outside the article but waits at Tasks too.
            if (want) { reading.parked = want; toTasks(); }
            else if (focus && (taskControl || focus.id === LIST_FILTER)) { reading.parkedControl = focus; toTasks(); }
            else if (onFallback) toTasks();
          } else if (want && list) { reading.parked = null; restored = true; restoreLogical(article, list, want, deps.language(), giveFocus); }
          // An empty complete paint has no task list, but can still have the List filter.
          else if (onFallback && reading.parkedControl && (list || reading.parkedControl.id === LIST_FILTER)) {
            back = reading.parkedControl; reading.parkedControl = null; backFallback = article.querySelector<HTMLElement>(TASKS_HEADING);
          } else if (want || onFallback || (taskControl && !list)) {
            // Complete detail without the remembered target (e.g. no task rows): nothing stays parked;
            // focus stays at the Tasks heading, the nearby fallback.
            reading.parked = null; reading.parkedControl = null; toTasks();
          }
        }
        if (back && !restored && !(back.reading && !sameReading)) {
          // Focus inside a plan returns only to that same plan (source + ID), never a same-ID item elsewhere.
          const f = back;
          const owner = focusOwner(painted, f);
          const target = f.index < 0 ? owner : owner?.querySelectorAll<HTMLElement>(FOCUSABLE)[f.index];
          if (!target && sameReading && article && (f.id.startsWith('preview-item-') || f.id === 'preview-toggle')) {
            backFallback = article.querySelector<HTMLElement>('[data-testid="preview-toggle"] button') ?? article.querySelector<HTMLElement>(TASKS_HEADING);
          }
          if (!target && !backFallback && sameReading) backFallback = deps.missingFocus?.(painted, f.id) ?? null;
          const landing = target ?? backFallback ?? (coverage && back === focus ? coverageLanding(painted, coverage) : null);
          if (landing) giveFocus(landing);
        }
      },
      /** After focus restoration and its notices (which change layout above the rows), never before. */
      restoreAnchor() {
        if (sameReading && reading && complete && reading.anchor) { if (list) applyAnchor(list, reading.anchor); reading.anchor = null; }
      },
      restoreSelections(painted: HTMLElement) {
        const nextText = painted.querySelector<HTMLTextAreaElement>('[data-testid="summary-text"]');
        const nextSupport = painted.querySelector<HTMLTextAreaElement>('[data-testid="reporting-support-preview"]');
        if(nextSupport && supportSelection && nextSupport.dataset.observation===supportSelection.observation && nextSupport.value===supportSelection.value){nextSupport.setSelectionRange(supportSelection.start,supportSelection.end,supportSelection.direction);nextSupport.scrollTop=supportSelection.top;}
        if (nextText && textSelection) { nextText.setSelectionRange(textSelection.start, textSelection.end, textSelection.direction); nextText.scrollTop = textSelection.top; }
        const nextTask = painted.querySelector<HTMLTextAreaElement>('textarea[data-task-copy-generation]');
        if (sameReading && taskSelection?.reading === reading && nextTask && nextTask.dataset.testid === taskSelection.item && nextTask.dataset.taskCopyGeneration === taskSelection.generation && nextTask.value === taskSelection.value) {
          nextTask.setSelectionRange(taskSelection.start, taskSelection.end, taskSelection.direction);
          nextTask.scrollTop = taskSelection.top;
        }
        if (!sameReading || complete) taskSelection = null;
      },
      /** Last: the paint stands, so what waited for it runs. */
      finish(painted: HTMLElement) {
        paintedReading = reading;
        for (const then of readingFollowUps) then(painted);
      },
    };
  }

  /** Drops the task-reading state and any focus waiting to return. */
  const clear = () => { deferredFocus = null; retireReadingUi(); reading = null; paintedReading = null; };
  return {
    capture, view, clear, returnFocus,
    /** The current reading; a new object once it was left, even for the same plan. */
    get current(): { readonly plan: string } | null { return reading; },
    dropFocus() { deferredFocus = null; },
    dispose() { disposed = true; focusReturn.abort(); clear(); },
  };
}
