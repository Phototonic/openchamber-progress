// Setup's storage part: how much space the database takes, compacting it, and its clean-up backups
// (docs/ui/setup.md, Storage). The state outlives repaints and is read again on each visit to Setup.
import { BACKUP_LIST, BACKUP_NAME, COMPACTION_REFUSALS, STORAGE_ROUTES, type CleanupBackup, type CompactionRefusalCode, type CompactionState, type StorageRead } from '../../shared/storage-care.ts';
import type { ViewContext } from './view-context.ts';
import { button, el, testid } from './components.ts';
import { absoluteTime } from './format.ts';
import { resolveLanguage, type InterfaceLanguage } from './i18n.ts';
import type { ServiceHost } from './source.ts';

const EN = {
  title: 'Storage',
  loading: 'Reading the size…',
  readFailed: 'The size could not be read.',
  again: 'Check again',
  uses: (size: string) => `The progress database takes up ${size}.`,
  free: (size: string) => `${size} of it can be freed.`,
  nothing: 'There is nothing to free.',
  compact: 'Compact',
  confirmTitle: 'Compact the database?',
  confirmKept: 'All plans, revisions and documents are kept.',
  confirmPause: 'Reporting pauses briefly. An agent that reports meanwhile is told to try again. It is best to do this while no agents are working.',
  confirm: 'Compact now',
  cancel: 'Cancel',
  checking: 'Checking the database…',
  compacting: 'Compacting. Reporting is paused…',
  done: (freed: string, size: string) => `Done. ${freed} freed; the database now takes up ${size}.`,
  refused: {
    busy: 'The database is in use. Nothing was changed. Try again in a moment.',
    corrupt: 'The database is damaged, so it was not compacted. It was left exactly as it was. Agent Progress cannot repair it.',
    space: 'There is not enough free disk space. Nothing was changed.',
    permission: 'The system did not allow the change. Nothing was changed. Check the permissions of the progress folder.',
    other: 'This database cannot be compacted. Nothing was changed.',
  },
  needed: (size: string) => `About ${size} must be free, in the system’s temporary folder too.`,
  unknown: 'It is not known how this ended. The database is either as before or already compacted; your history is kept.',
  backups: 'Clean-up backups',
  backupsNote: 'Made before plans were first archived or deleted. They can still contain plans you deleted.',
  backup: (date: string, size: string) => `${date}, ${size}`,
  remove: 'Remove',
  removeNamed: (backup: string) => `Remove the backup of ${backup}`,
  removeAll: (count: number) => `Remove all ${count}`,
  removeOneTitle: 'Remove this backup?',
  removeAllTitle: (count: number, size: string) => `Remove all ${count} listed backups (${size})?`,
  permanent: 'This cannot be undone.',
  removeConfirm: 'Remove permanently',
  removing: 'Removing…',
  removed: (count: number) => count === 1 ? 'The backup was removed.' : `${count} backups were removed.`,
  removeRefused: { conflict: 'The backups changed since they were listed. Nothing was removed. Check the list and try again.', busy: 'The database is in use. Nothing was removed. Try again in a moment.', other: 'Not every backup could be removed. The list shows what is left.', unknown: 'It is not known how this ended. Some may have been removed. Check the list again.' },
};
type Copy = typeof EN;
const russianBackups = (n: number) => n % 10 === 1 && n % 100 !== 11 ? 'копия' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? 'копии' : 'копий';
const RU: Copy = {
  title: 'Хранилище',
  loading: 'Чтение размера…',
  readFailed: 'Не удалось прочитать размер.',
  again: 'Проверить снова',
  uses: size => `База данных прогресса занимает ${size}.`,
  free: size => `Можно освободить ${size}.`,
  nothing: 'Освобождать нечего.',
  compact: 'Сжать',
  confirmTitle: 'Сжать базу данных?',
  confirmKept: 'Все планы, ревизии и документы сохранятся.',
  confirmPause: 'Приём отчётов ненадолго приостановится. Агент, который отправит отчёт в это время, получит ответ, что нужно повторить. Лучше делать это, когда агенты не работают.',
  confirm: 'Сжать сейчас',
  cancel: 'Отмена',
  checking: 'Проверка базы данных…',
  compacting: 'Сжатие. Приём отчётов приостановлен…',
  done: (freed, size) => `Готово. Освобождено ${freed}; теперь база данных занимает ${size}.`,
  refused: {
    busy: 'База данных занята. Ничего не изменено. Повторите чуть позже.',
    corrupt: 'База данных повреждена, поэтому сжатие не выполнено. Она оставлена в точности как была. Agent Progress не может её восстановить.',
    space: 'Недостаточно свободного места на диске. Ничего не изменено.',
    permission: 'Система не разрешила изменение. Ничего не изменено. Проверьте права на папку прогресса.',
    other: 'Эту базу данных нельзя сжать. Ничего не изменено.',
  },
  needed: size => `Должно быть свободно около ${size}, в том числе в системной временной папке.`,
  unknown: 'Неизвестно, чем это закончилось. База данных либо осталась прежней, либо уже сжата; история сохранена.',
  backups: 'Резервные копии очистки',
  backupsNote: 'Созданы перед первым архивированием или удалением планов. В них могут оставаться удалённые вами планы.',
  backup: (date, size) => `${date}, ${size}`,
  remove: 'Удалить',
  removeNamed: backup => `Удалить резервную копию: ${backup}`,
  removeAll: count => `Удалить все (${count})`,
  removeOneTitle: 'Удалить эту резервную копию?',
  removeAllTitle: (count, size) => `Удалить все резервные копии из списка (${count}, ${size})?`,
  permanent: 'Это действие нельзя отменить.',
  removeConfirm: 'Удалить навсегда',
  removing: 'Удаление…',
  removed: count => count === 1 ? 'Резервная копия удалена.' : `Удалено: ${count} ${russianBackups(count)}.`,
  removeRefused: { conflict: 'Копии изменились после показа списка. Ничего не удалено. Проверьте список и повторите.', busy: 'База данных занята. Ничего не удалено. Повторите чуть позже.', other: 'Удалены не все копии. В списке показаны оставшиеся.', unknown: 'Неизвестно, чем это закончилось. Часть копий могла быть удалена. Проверьте список снова.' },
};
const ZH: Copy = {
  title: '存储空间',
  loading: '正在读取大小…',
  readFailed: '无法读取大小。',
  again: '重新检查',
  uses: size => `进度数据库占用 ${size}。`,
  free: size => `其中 ${size} 可以释放。`,
  nothing: '没有可释放的空间。',
  compact: '压缩',
  confirmTitle: '压缩数据库？',
  confirmKept: '所有计划、修订和文档都会保留。',
  confirmPause: '进度上报会短暂暂停。此时上报的智能体会收到稍后重试的答复。建议在没有智能体工作时进行。',
  confirm: '立即压缩',
  cancel: '取消',
  checking: '正在检查数据库…',
  compacting: '正在压缩，上报已暂停…',
  done: (freed, size) => `完成。已释放 ${freed}，数据库现在占用 ${size}。`,
  refused: {
    busy: '数据库正在使用中。未作任何更改。请稍后重试。',
    corrupt: '数据库已损坏，因此未进行压缩。数据库保持原样。Agent Progress 无法修复它。',
    space: '磁盘可用空间不足。未作任何更改。',
    permission: '系统不允许此更改。未作任何更改。请检查进度文件夹的权限。',
    other: '无法压缩此数据库。未作任何更改。',
  },
  needed: size => `需要约 ${size} 的可用空间，系统临时文件夹也是如此。`,
  unknown: '无法确定结果。数据库要么保持原样，要么已完成压缩；历史记录均已保留。',
  backups: '清理备份',
  backupsNote: '在首次归档或删除计划之前创建，其中可能仍包含您已删除的计划。',
  backup: (date, size) => `${date}，${size}`,
  remove: '移除',
  removeNamed: backup => `移除备份：${backup}`,
  removeAll: count => `全部移除（${count}）`,
  removeOneTitle: '移除此备份？',
  removeAllTitle: (count, size) => `移除列出的全部 ${count} 个备份（${size}）？`,
  permanent: '此操作无法撤销。',
  removeConfirm: '永久移除',
  removing: '正在移除…',
  removed: count => `已移除 ${count} 个备份。`,
  removeRefused: { conflict: '备份在列出后发生了变化。未移除任何备份。请检查列表后重试。', busy: '数据库正在使用中。未移除任何备份。请稍后重试。', other: '未能移除所有备份。列表显示剩余的备份。', unknown: '无法确定结果。部分备份可能已被移除。请重新检查列表。' },
};
const COPY: Record<InterfaceLanguage, Copy> = { en: EN, ru: RU, 'zh-CN': ZH };

/** `184 MB`: decimal units, as file managers show them. */
export function bytesText(bytes: number, locale: string): string {
  const units = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'];
  const step = Math.min(units.length - 1, Math.floor(Math.log10(Math.max(1, bytes)) / 3)), value = bytes / 1000 ** step;
  return new Intl.NumberFormat(locale, { style: 'unit', unit: units[step], unitDisplay: 'short', maximumFractionDigits: value < 10 && step > 0 ? 1 : 0 }).format(value);
}

const isRec = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const isSize = (v: unknown): v is number => Number.isSafeInteger(v) && (v as number) >= 0;
function parseCompaction(v: unknown): CompactionState | null {
  if (!isRec(v)) return null;
  if (v.state === 'idle' || v.state === 'unknown') return { state: v.state };
  if (v.state === 'running' && (v.phase === 'checking' || v.phase === 'compacting')) return { state: 'running', phase: v.phase };
  if (v.state === 'done' && isSize(v.before) && isSize(v.after)) return { state: 'done', before: v.before, after: v.after };
  if (v.state === 'refused' && COMPACTION_REFUSALS.includes(v.code as CompactionRefusalCode) && (v.neededBytes === undefined || isSize(v.neededBytes)))
    return { state: 'refused', code: v.code as CompactionRefusalCode, ...(isSize(v.neededBytes) ? { neededBytes: v.neededBytes } : {}) };
  return null;
}
/** Null for anything but a complete reading of the contract. */
export function parseStorageRead(body: string): StorageRead | null {
  let v: unknown; try { v = JSON.parse(body); } catch { return null; }
  if (!isRec(v) || typeof v.storeId !== 'string' || !v.storeId || !isSize(v.bytes) || !isSize(v.reclaimableBytes) || !Array.isArray(v.backups) || v.backups.length > BACKUP_LIST) return null;
  const compaction = parseCompaction(v.compaction), backups: CleanupBackup[] = [];
  for (const b of v.backups) {
    if (!isRec(b) || typeof b.name !== 'string' || !BACKUP_NAME.test(b.name) || !isSize(b.bytes) || typeof b.createdAt !== 'string' || Number.isNaN(Date.parse(b.createdAt))) return null;
    backups.push({ name: b.name, bytes: b.bytes, createdAt: b.createdAt });
  }
  return compaction && { storeId: v.storeId, bytes: v.bytes, reclaimableBytes: v.reclaimableBytes, backups, compaction };
}
type Reply = { ok: true; read: StorageRead } | { ok: false; code: string };
async function request(host: ServiceHost, path: string, body?: object): Promise<Reply> {
  try {
    const r = await host.serviceRequest({ method: body ? 'POST' : 'GET', path, ...(body ? { body: JSON.stringify(body) } : {}) });
    if (r.status === 200) { const read = parseStorageRead(r.body); return read ? { ok: true, read } : { ok: false, code: 'no-answer' }; }
    const error: unknown = JSON.parse(r.body)?.error;
    return { ok: false, code: typeof error === 'string' ? error : 'no-answer' };
  } catch { return { ok: false, code: 'no-answer' }; }
}

type Confirming = { action: 'compact' } | { action: 'remove'; backups: CleanupBackup[]; opener: string };
type Notice = { tone: 'done' | 'refused'; text: (copy: Copy, size: (bytes: number) => string) => string };
const POLL_MS = 500;
interface State {
  /** The Setup visit and Store this belongs to. */
  key: string | null;
  read: StorageRead | null; failed: boolean; loading: boolean;
  confirming: Confirming | null; working: 'compact' | 'remove' | null; notice: Notice | null;
}
const fresh = (key: string | null): State => ({ key, read: null, failed: false, loading: false, confirming: null, working: null, notice: null });
let state = fresh(null), view: ViewContext<unknown> | null = null, visit = 0, live: HTMLElement | null = null;

/** Setup was closed or hidden. The service finishes what it was asked to do; the next visit reads the result. */
export function retireStorage() { visit++; }

/** Null unless this service offers it for the Store that Setup shows. */
export function storageSection<U>(vc: ViewContext<U>, storeId: string | undefined): HTMLElement | null {
  if (vc.health?.storageCare !== 1 || !storeId) return null;
  view = vc as unknown as ViewContext<unknown>;
  const key = JSON.stringify([visit, storeId, vc.ctx?.connection?.account ?? '']);
  if (state.key !== key) state = fresh(key);
  if (!state.read && !state.failed && !state.loading && document.visibilityState !== 'hidden') void load();
  return paint(vc as unknown as ViewContext<unknown>);
}

function change(mine: State, patch: Partial<State>) {
  if (state !== mine) return;
  Object.assign(mine, patch);
  view?.updateUi(() => ({}));
}
const current = (mine: State) => () => state === mine && state.key?.startsWith(`[${visit},`) === true;
const accept = (mine: State, read: StorageRead) => mine.key !== null && JSON.parse(mine.key)[1] === read.storeId;

async function load() {
  const mine = state; mine.loading = true;
  const r = await request(view!.service(current(mine)), STORAGE_ROUTES.read);
  if (!current(mine)()) return;
  const ok = r.ok && accept(mine, r.read);
  change(mine, { loading: false, failed: !ok, read: ok ? r.read : mine.read });
  // Another window, or this one before it was hidden, started it.
  if (ok && r.read.compaction.state === 'running') void compact(true);
}

const unknown: Notice = { tone: 'refused', text: t => t.unknown };
/** Null while it runs. `idle` after a start means that the service began again and has forgotten it. */
const outcome = (c: CompactionState): Notice | null =>
  c.state === 'done' ? { tone: 'done', text: (t, size) => t.done(size(Math.max(0, c.before - c.after)), size(c.after)) }
    : c.state === 'refused' ? { tone: 'refused', text: (t, size) => {
      const known = c.code in t.refused ? c.code as keyof Copy['refused'] : 'other';
      return `${t.refused[known]}${c.neededBytes ? ` ${t.needed(size(c.neededBytes))}` : ''}`;
    } } : c.state === 'running' ? null : unknown;
const isRefusal = (code: string): code is CompactionRefusalCode => COMPACTION_REFUSALS.includes(code as CompactionRefusalCode);

async function compact(joined = false) {
  const mine = state, { read } = mine;
  if (!read || mine.working) return;
  change(mine, { confirming: null, working: 'compact', notice: null });
  const still = current(mine), service = view!.service(still);
  // Setup's own status reads wait until it is over: the two need the same writer slots.
  await view!.holdSetup(async () => {
    let r: Reply = joined ? { ok: true, read } : await request(service, STORAGE_ROUTES.compact, { storeId: read.storeId, confirmed: true });
    // Only the reply to the request itself can refuse it. Any later failure is no answer about it.
    if (!r.ok && isRefusal(r.code) && still()) { change(mine, { working: null, notice: outcome({ state: 'refused', code: r.code }) }); return; }
    const before = JSON.stringify(read.compaction);
    let started = r.ok, misses = 0;
    for (;;) {
      if (!still()) return;
      if (r.ok && accept(mine, r.read)) {
        misses = 0;
        const { compaction } = r.read, notice = outcome(compaction);
        // Without a sign that the request arrived, the state from before it says nothing about it.
        if (notice) { change(mine, { working: null, read: r.read, notice: started || JSON.stringify(compaction) !== before ? notice : unknown }); return; }
        started = true;
        change(mine, { read: r.read });
      } else if (++misses > 3) { change(mine, { working: null, failed: true, notice: unknown }); return; }
      await new Promise(resolve => setTimeout(resolve, POLL_MS));
      if (!still()) return;
      r = await request(service, STORAGE_ROUTES.read);
    }
  });
}

async function remove(backups: CleanupBackup[]) {
  const mine = state, { read } = mine;
  if (!read || mine.working) return;
  change(mine, { confirming: null, working: 'remove', notice: null });
  const still = current(mine), service = view!.service(still);
  await view!.holdSetup(async () => {
    const r = await request(service, STORAGE_ROUTES.removeBackups, { storeId: read.storeId, names: backups.map(b => b.name), confirmed: true });
    if (!still()) return;
    const refused = !r.ok && (r.code === 'conflict' || r.code === 'busy') ? r.code : null;
    const after = r.ok ? r : await request(service, STORAGE_ROUTES.read);
    if (!still()) return;
    const known = after.ok && accept(mine, after.read) ? after.read : null;
    // What is still listed decides, whatever the reply was.
    const left = known && backups.some(b => known.backups.some(k => k.name === b.name));
    const notice: Notice = refused ? { tone: 'refused', text: t => t.removeRefused[refused] }
      : known && !left ? { tone: 'done', text: t => t.removed(backups.length) }
        : { tone: 'refused', text: t => t.removeRefused[known ? 'other' : 'unknown'] };
    change(mine, { working: null, notice, ...(known ? { read: known } : { failed: true }) });
  });
}

const heading = (root: HTMLElement) => root.querySelector<HTMLElement>('[data-testid="storage-heading"]');
function paint(vc: ViewContext<unknown>): HTMLElement {
  const s = state, locale = vc.env.locale, t = COPY[resolveLanguage('auto', locale)], size = (bytes: number) => bytesText(bytes, locale);
  const box = testid(el('section', 'ap-storage'), 'setup-storage');
  box.setAttribute('aria-labelledby', 'storage-heading'); box.setAttribute('aria-busy', String(!!s.working || s.loading));
  const title = testid(el('h3', 'ap-setup-title', t.title), 'storage-heading');
  title.id = 'storage-heading'; title.tabIndex = -1;
  box.append(title);
  const { read, confirming, working } = s;
  if (read) box.append(testid(el('p', 'ap-note', `${t.uses(size(read.bytes))} ${read.reclaimableBytes ? t.free(size(read.reclaimableBytes)) : t.nothing}`), 'storage-size'));
  else if (!s.failed) box.append(el('p', 'ap-note', t.loading));
  // One node for the whole frame, so that a repaint does not repeat what was already announced.
  live ??= testid(el('p'), 'storage-status');
  live.setAttribute('role', 'status');
  const message = working === 'remove' ? t.removing
    : working ? read?.compaction.state === 'running' && read.compaction.phase === 'checking' ? t.checking : t.compacting
    : s.notice ? s.notice.text(t, size) : s.failed ? t.readFailed : '';
  if (live.textContent !== message) live.textContent = message;
  live.className = !message ? 'ap-sr' : !working && (s.notice?.tone === 'refused' || s.failed) ? 'ap-doc-warn' : 'ap-note';
  box.append(live);
  if (s.failed) button(box, 'storage-again', t.again, () => { change(s, { failed: false, read: null, notice: null }); }, 'outline');
  if (!read || s.failed) return box;

  const ask = (next: Confirming) => { if (s.working) return; vc.handoff({ to: 'storage-cancel' }); change(s, { confirming: next, notice: null }); };
  const card = (id: string, name: string, body: string[], action: string, run: () => void, opener: string, destructive: boolean) => {
    const confirm = testid(el('div', 'ap-cleanup-confirm'), id);
    confirm.setAttribute('role', 'group'); confirm.setAttribute('aria-labelledby', `${id}-title`); confirm.setAttribute('aria-describedby', `${id}-text`);
    const head = el('p', 'ap-cleanup-title', name); head.id = `${id}-title`;
    const words = el('div', 'ap-storage-words'); words.id = `${id}-text`;
    for (const line of body) words.append(el('p', '', line));
    const row = el('div', 'ap-row');
    const cancel = () => { vc.handoff({ to: opener, heading }); change(s, { confirming: null }); };
    button(row, 'storage-cancel', t.cancel, cancel, 'outline');
    button(row, 'storage-confirm', action, () => { vc.handoff({ heading }); run(); }, destructive ? 'destructive' : 'default');
    confirm.append(head, words, row);
    confirm.addEventListener('keydown', event => { if (event.key === 'Escape') { event.preventDefault(); event.stopPropagation(); cancel(); } });
    return confirm;
  };
  if (confirming?.action === 'compact') box.append(card('storage-compact-confirm', t.confirmTitle, [t.confirmKept, t.confirmPause], t.confirm, () => void compact(), 'storage-compact', false));
  else if (read.reclaimableBytes && !working) button(box, 'storage-compact', t.compact, () => ask({ action: 'compact' }), 'outline');

  if (!read.backups.length) return box;
  const name = (b: CleanupBackup) => t.backup(absoluteTime(b.createdAt, locale), size(b.bytes));
  const sub = el('h4', 'ap-storage-sub', t.backups); sub.id = 'storage-backups-heading';
  const list = testid(el('ul', 'ap-storage-backups'), 'storage-backups'); list.setAttribute('aria-labelledby', sub.id);
  box.append(sub, el('p', 'ap-note', t.backupsNote), list);
  for (const b of read.backups) {
    const item = el('li'), id = `storage-remove-${b.name}`;
    const label = el('span', '', name(b)); label.title = b.name;
    item.append(label); list.append(item);
    if (working || confirming) continue;
    button(item, id, t.remove, () => ask({ action: 'remove', backups: [b], opener: id }), 'outline')
      .querySelector('button')?.setAttribute('aria-label', t.removeNamed(name(b)));
  }
  if (confirming?.action === 'remove') {
    const all = confirming.backups.length > 1;
    box.append(card('storage-remove-confirm', all ? t.removeAllTitle(confirming.backups.length, size(confirming.backups.reduce((n, b) => n + b.bytes, 0))) : t.removeOneTitle,
      [...(all ? [] : [name(confirming.backups[0]!)]), t.permanent], t.removeConfirm, () => void remove(confirming.backups), confirming.opener, true));
  } else if (read.backups.length > 1 && !working && !confirming)
    button(box, 'storage-remove-all', t.removeAll(read.backups.length), () => ask({ action: 'remove', backups: read.backups, opener: 'storage-remove-all' }), 'outline');
  return box;
}
