// Slot: the stage board and the change header. A plain first version that proves the seam: one row per change, and the
// states a read can be in. Its words, its stylesheet text and its renderers are this module's own.
import { button, el, loadingBlock, testid } from './components.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { labelFor } from './openspec.ts';
import type { BoardViewModule, ChangeHeaderSlot, StageBoardSlot } from './openspec-shell.ts';

const t = (en: string, ru: string, zh: string) => ({ en, ru, 'zh-CN': zh });
export const boardViewStrings = {
  heading: t('OpenSpec changes', 'Изменения OpenSpec', 'OpenSpec 变更'),
  backToPlans: t('Back to plans', 'К планам', '返回计划'),
  worktreeLine: t('Worktree {name}', 'Рабочее дерево {name}', '工作树 {name}'),
  repoLine: t('Registered OpenSpec repository {id}', 'Зарегистрированный репозиторий OpenSpec {id}', '已注册的 OpenSpec 仓库 {id}'),
  noFolder: t('This worktree has no OpenSpec folder.', 'В этом рабочем дереве нет папки OpenSpec.', '此工作树没有 OpenSpec 文件夹。'),
  noChanges: t('This worktree has an OpenSpec folder but no changes yet.', 'В папке OpenSpec этого рабочего дерева пока нет изменений.', '此工作树的 OpenSpec 文件夹中还没有变更。'),
  readFailed: t('OpenSpec changes could not be read.', 'Не удалось прочитать изменения OpenSpec.', '无法读取 OpenSpec 变更。'),
  tryAgain: t('Try again', 'Повторить', '重试'),
  notKnownWorktree: t('OpenChamber does not list this worktree, so its OpenSpec changes are not read.', 'OpenChamber не знает это рабочее дерево, поэтому его изменения OpenSpec не читаются.', 'OpenChamber 未列出此工作树，因此不会读取其 OpenSpec 变更。'),
  worktreeGone: t('This worktree is no longer listed by OpenChamber.', 'OpenChamber больше не показывает это рабочее дерево.', 'OpenChamber 已不再列出此工作树。'),
} as const;
type Key = keyof typeof boardViewStrings;
const say = (key: Key, locale: InterfaceLanguage, vars: Record<string, string> = {}) =>
  boardViewStrings[key][locale].replace(/\{(\w+)\}/g, (_, k: string) => vars[k] ?? `{${k}}`);

export const BOARD_VIEW_CSS = `
.ap-openspec-rows{display:flex;flex-direction:column;gap:2px;margin:0;padding:0;list-style:none}
`;

function scopeLine(slot: StageBoardSlot | ChangeHeaderSlot) {
  const { scope, locale } = slot;
  return el('p', 'ap-note', scope.store !== null ? say('repoLine', locale, { id: scope.label }) : say('worktreeLine', locale, { name: scope.label }));
}

function renderStageBoard(slot: StageBoardSlot): HTMLElement {
  const { locale, stage, scope } = slot;
  const box = testid(el('section', 'ap-openspec-stage'), 'openspec-stage-board');
  if (slot.placement !== 'rail') button(box, 'openspec-back', say('backToPlans', locale), slot.calls.back, 'ghost');
  box.append(testid(el('h2', 'ap-h', say('heading', locale)), 'openspec-stage-heading'), scopeLine(slot));
  if (scope.unavailable) { box.append(el('p', 'ap-note', say(scope.unavailable === 'removed' ? 'worktreeGone' : 'notKnownWorktree', locale))); return box; }
  if (slot.drafts) box.append(slot.drafts);
  const read = stage.active;
  if (read.state === 'loading') { box.append(loadingBlock(locale)); return box; }
  if (read.state === 'failed') {
    box.append(el('p', 'ap-note', say('readFailed', locale)));
    button(box, 'openspec-retry', say('tryAgain', locale), slot.calls.refresh, 'ghost');
    return box;
  }
  const page = read.value;
  if (page.reply.root.state === 'no-openspec-folder') { box.append(el('p', 'ap-note', say('noFolder', locale))); return box; }
  if (page.reply.root.state === 'openspec-folder-unusable') { box.append(el('p', 'ap-note', say('readFailed', locale))); return box; }
  if (!page.changes.length) { box.append(el('p', 'ap-note', say('noChanges', locale))); return box; }
  const rows = el('ul', 'ap-openspec-rows');
  for (const change of page.changes) {
    const row = el('li');
    button(row, 'openspec-change-row', labelFor(change.identity.name).text, () => slot.calls.chooseChange(change.identity), 'ghost');
    rows.append(row);
  }
  box.append(rows);
  return box;
}

function renderChangeHeader(slot: ChangeHeaderSlot): HTMLElement {
  const { locale, change } = slot;
  const head = testid(el('header', 'ap-openspec-change-head'), 'openspec-change-header');
  if (slot.placement === 'board-narrow') button(head, 'openspec-back', say('backToPlans', locale), slot.calls.back, 'ghost');
  head.append(testid(el('h2', 'ap-h', labelFor(change.identity.name).text), 'openspec-change-name'));
  if (slot.actions) head.append(slot.actions);
  return head;
}

export const boardView: BoardViewModule = { renderStageBoard, renderChangeHeader };
