// Which planning tools the menus offer: one choice per tool, kept on this device, and for Automatic what the service sees in
// the folders this frame may read. Nothing is looked for on behalf of a tool that is always shown or hidden.
import { LIMITS } from '../../shared/progress.ts';
import { PLANNING_TOOLS, PLANNING_TOOLS_LIMITS, isPlanningDirectory, planningToolsEnabled, type PlanningTool } from '../../shared/planning-tools.ts';
import { projectPlansEnabled, superpowersElsewhereEnabled } from '../../shared/project-plans.ts';
import { DeviceChoice, type DeviceStorage, type DeviceStorageValue } from './device-choice.ts';
import type { InterfaceLanguage } from './i18n.ts';
import { directoryKey } from './path.ts';
import { readPlanningTools, type ServiceHost } from './source.ts';

export { PLANNING_TOOLS, type PlanningTool };
/** The tools' own names, the same in every language. */
export const TOOL_NAMES: Record<PlanningTool, string> = { openspec: 'OpenSpec', beads: 'Beads', speckit: 'Spec Kit', superpowers: 'Superpowers', omo: 'Oh My OpenAgent', slim: 'OmO-Slim', gsd: 'GSD' };
/** The one order the tools have anywhere they are listed: by name. */
export const TOOLS_BY_NAME: readonly PlanningTool[] = [...PLANNING_TOOLS].sort((a, b) => TOOL_NAMES[a].localeCompare(TOOL_NAMES[b], 'en', { sensitivity: 'base' }));
/** The tools a service without project plan reading knows. It refuses a question about any other. */
const FIRST_TOOLS: readonly PlanningTool[] = ['openspec', 'beads'];

export const TOOL_CHOICES = ['auto', 'show', 'hide'] as const;
export type ToolChoice = typeof TOOL_CHOICES[number];
const isChoice = (value: unknown): value is ToolChoice => (TOOL_CHOICES as readonly unknown[]).includes(value);
/** One record per tool, so that two frames that change one each do not undo each other. */
export const toolRecord = (tool: PlanningTool): string => `planning-tool-${tool}.v1`;
function storedChoice(value: DeviceStorageValue | undefined): ToolChoice | null {
  if (value === undefined) return null;
  if (value && typeof value === 'object' && !Array.isArray(value) && Object.keys(value).length === 2 && value.v === 1 && isChoice(value.choice)) return value.choice;
  throw Error('readFailed');
}

/** How long an answer counts before the folders are looked at again: a project may start using a tool while the frame is open. */
export const TOOLS_AGE_MS = 60_000;
/** Requests one look may take. Folders beyond them count as unused; Always show offers the tool all the same. */
const MAX_REQUESTS = 4;
/** Older answers go once there are more than this. */
const SEEN_KEPT = 1024;

const COPY = {
  en: { title: 'Planning tools', auto: 'Automatic', show: 'Always show', hide: 'Hide', about: 'Automatic shows a tool only when a project uses it.', unsupported: 'This version of OpenChamber can’t save these choices.', saving: 'Saving…', saved: 'Saved.', readFailed: 'Couldn’t read a saved choice. Using Automatic.', saveFailed: 'Couldn’t save this choice. Keeping the previous one.' },
  ru: { title: 'Инструменты планирования', auto: 'Авто', show: 'Всегда показывать', hide: 'Скрывать', about: 'В автоматическом режиме инструмент виден, только если проект его использует.', unsupported: 'Эта версия OpenChamber не может сохранить этот выбор.', saving: 'Сохранение…', saved: 'Сохранено.', readFailed: 'Не удалось прочитать сохранённый выбор. Используется автоматический режим.', saveFailed: 'Не удалось сохранить выбор. Прежний выбор сохранён.' },
  'zh-CN': { title: '规划工具', auto: '自动', show: '始终显示', hide: '隐藏', about: '选择“自动”时，仅在项目使用该工具时显示。', unsupported: '此版本的 OpenChamber 无法保存这些选择。', saving: '正在保存…', saved: '已保存。', readFailed: '无法读取已保存的选择。将使用“自动”。', saveFailed: '无法保存此选择。将保留之前的选择。' },
} satisfies Record<InterfaceLanguage, Record<string, string>>;
export const planningToolsCopy = (locale: InterfaceLanguage) => COPY[locale];

export interface PlanningToolsHooks {
  storage: DeviceStorage;
  /** A proxy whose requests are refused once `current` is false. */
  service(current: () => boolean): ServiceHost;
  health(): { readonly planningTools?: unknown; readonly projectPlans?: unknown; readonly superpowersElsewhere?: unknown } | null;
  /** The account and the folders a reading may be opened for, in the host's order; null while the host has not listed them. */
  context(): { account: string | null; folders: readonly string[] | null };
  changed(): void;
  now?(): number;
}

/** `looked` is false for a folder beyond the requests one look may take: it counts as unused, but that was not seen. */
interface Seen { used: boolean; at: number; looked: boolean }

export class PlanningTools {
  private readonly hooks: PlanningToolsHooks;
  private readonly choices: Record<PlanningTool, DeviceChoice<ToolChoice>>;
  private account: string | null = null;
  private folders: readonly string[] = [];
  /** By tool and folder: whether the folder uses it, and when that was seen. */
  private seen = new Map<string, Seen>();
  /** The last look failed: a folder without an answer may use anything. */
  private failedAt: number | null = null;
  private asking = false;
  /** Moves on when what is being asked no longer matters. */
  private turn = 0;
  private painted = '';
  /** Moves on when a look finds that a folder began or stopped using a tool: the plans shown for that folder depend on it. */
  private found = 0;
  private disposed = false;

  constructor(hooks: PlanningToolsHooks) {
    this.hooks = hooks;
    const choice = (tool: PlanningTool) => new DeviceChoice<ToolChoice>({ storage: hooks.storage, changed: () => this.observe(), key: toolRecord(tool), fallback: 'auto', valid: isChoice, read: storedChoice, record: value => ({ v: 1, choice: value }) });
    this.choices = Object.fromEntries(PLANNING_TOOLS.map(tool => [tool, choice(tool)])) as Record<PlanningTool, DeviceChoice<ToolChoice>>;
  }

  // -- what the menus ask -----------------------------------------------------------------------

  /** Whether this tool alone is reason enough to offer Project plans. */
  offered(tool: PlanningTool): boolean {
    const { value, known } = this.choices[tool].choice();
    if (value !== 'auto') return value === 'show';
    if (!known) return false;
    // A service that cannot say hides nothing.
    if (!planningToolsEnabled(this.hooks.health())) return true;
    return this.folders.some(folder => this.seen.get(this.key(tool, folder))?.used ?? this.failedAt !== null);
  }
  /** Whether this folder uses the tool, or null while that is not known. */
  uses(tool: PlanningTool, folder: string): boolean | null {
    const seen = this.seen.get(this.key(tool, folder));
    return seen?.looked ? seen.used : null;
  }
  /** Where the board opens the plans of `tools`: `folder`, unless it is known to use none of them while another one uses some. */
  startingFolder(tools: readonly PlanningTool[], folder: string | null): string | null {
    const shown = tools.filter(tool => this.choices[tool].choice().value !== 'hide');
    if (folder !== null && shown.some(tool => this.uses(tool, folder) !== false)) return folder;
    return this.folders.find(other => shown.some(tool => this.uses(tool, other))) ?? folder;
  }
  /** Look again now, whatever the age of the answers: the reader asked for a refresh. */
  recheck(): void { this.failedAt = null; for (const seen of this.seen.values()) seen.at = -Infinity; this.observe(); }
  choice(tool: PlanningTool): { value: ToolChoice; supported: boolean; pending: boolean } { return this.choices[tool].choice(); }
  choose(tool: PlanningTool, value: ToolChoice): void { this.choices[tool].choose(value); }
  /** The one line below the choices: saving, a failed read or write, or a saved choice. */
  status(locale: InterfaceLanguage): string {
    const states = PLANNING_TOOLS.map(tool => this.choices[tool].choice()), t = COPY[locale];
    return states.some(s => s.pending) ? t.saving : states.some(s => s.writeError) ? t.saveFailed : states.some(s => s.readError) ? t.readFailed : states.some(s => s.saveStatus === 'saved') ? t.saved : '';
  }

  // -- the frame's life -------------------------------------------------------------------------

  ready(deviceStorage: boolean): void { for (const tool of PLANNING_TOOLS) this.choices[tool].support(deviceStorage); }
  refresh(): void { for (const tool of PLANNING_TOOLS) this.choices[tool].refresh(); this.observe(); }
  visible(): void { for (const tool of PLANNING_TOOLS) this.choices[tool].visible(); this.observe(); }
  hidden(): void { for (const tool of PLANNING_TOOLS) this.choices[tool].hidden(); }
  dispose(): void { this.disposed = true; this.turn++; for (const tool of PLANNING_TOOLS) this.choices[tool].dispose(); }

  /** Take the frame's context as it is now, look at folders that need it, and say so when a menu or the plans of a folder would read differently. */
  observe(): void {
    if (this.disposed) return;
    const { account, folders } = this.hooks.context();
    if (account !== this.account) { this.account = account; this.folders = []; this.forget(); }
    // While the host lists its folders again, the ones it listed before stand.
    if (folders) this.folders = folders;
    this.ask();
    this.tell();
  }

  private now(): number { return (this.hooks.now ?? Date.now)(); }
  private key(tool: PlanningTool, folder: string): string { return `${tool}:${directoryKey(folder)}`; }
  private forget(): void { this.turn++; this.asking = false; this.seen.clear(); this.failedAt = null; }
  private tell(): void {
    const now = JSON.stringify([this.found, PLANNING_TOOLS.map(tool => [this.offered(tool), this.choices[tool].choice()])]);
    if (now === this.painted) return;
    this.painted = now;
    this.hooks.changed();
  }

  private ask(): void {
    if (this.asking || !planningToolsEnabled(this.hooks.health())) return;
    // The choices are read one by one; one look for all of them waits for the last.
    if (!PLANNING_TOOLS.every(tool => this.choices[tool].choice().known)) return;
    const tools = (projectPlansEnabled(this.hooks.health()) ? PLANNING_TOOLS : FIRST_TOOLS).filter(tool => this.choices[tool].choice().value === 'auto');
    const folders = this.folders.filter(isPlanningDirectory);
    if (!tools.length || !folders.length) return;
    const now = this.now(), old = (at: number) => now - at >= TOOLS_AGE_MS;
    if (this.failedAt !== null && !old(this.failedAt)) return;
    if (!folders.some(folder => tools.some(tool => { const seen = this.seen.get(this.key(tool, folder)); return !seen || old(seen.at); }))) return;
    this.asking = true;
    const turn = ++this.turn;
    void this.look(folders, tools, () => turn === this.turn && !this.disposed).then(answer => {
      if (turn !== this.turn || this.disposed) return;
      this.asking = false;
      this.failedAt = answer ? null : this.now();
      if (answer && [...answer].some(([key, now]) => { const was = this.seen.get(key); return was?.used !== now.used || was.looked !== now.looked; })) this.found++;
      // Another session's folder keeps its answer, so that going back to it does not hide its rows for a moment.
      if (answer) this.seen = this.seen.size > SEEN_KEPT ? answer : new Map([...this.seen, ...answer]);
      this.observe();
    });
  }

  private async look(folders: readonly string[], tools: PlanningTool[], current: () => boolean): Promise<Map<string, Seen> | null> {
    const host = this.hooks.service(current), answer = new Map<string, Seen>();
    const at = this.now(), encoder = new TextEncoder();
    // A service that does not know the key refuses the request.
    const elsewhere = tools.includes('superpowers') && superpowersElsewhereEnabled(this.hooks.health()) ? { elsewhere: true as const } : {};
    const rest = [...folders];
    for (let n = 0; rest.length && n < MAX_REQUESTS; n++) {
      const directories = rest.splice(0, PLANNING_TOOLS_LIMITS.directories);
      while (directories.length > 1 && encoder.encode(JSON.stringify({ directories, tools, ...elsewhere })).length > LIMITS.requestBytes) rest.unshift(directories.pop()!);
      const reply = await readPlanningTools(host, { directories, tools, ...elsewhere });
      if (!reply) return null;
      for (const tool of tools) directories.forEach((folder, place) => answer.set(this.key(tool, folder), { used: reply.used[tool]!.includes(place), at, looked: true }));
    }
    for (const folder of rest) for (const tool of tools) answer.set(this.key(tool, folder), { used: false, at, looked: false });
    return answer;
  }
}
