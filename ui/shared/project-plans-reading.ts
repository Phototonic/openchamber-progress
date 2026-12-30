// What the shell needs of a tool's reader: OpenSpec changes, Beads epics and the plans kept in files each have one. A reader
// reads, keeps and retires its own tool's plans; the shell owns the folder, the list and which plan is open.
import type { InterfaceLanguage } from './i18n.ts';
import type { RetireReason } from './openspec.ts';
import type { PlanningTool } from './planning-tools.ts';
import type { PlanRow, ToolSection } from './project-plans-list.ts';
import type { PlanFrame } from './project-plans-parts.ts';

export interface ToolReading {
  readonly tools: readonly PlanningTool[];
  /** The service can read this tool's plans. */
  readonly available: boolean;
  /** It holds, or is reading, the plans of a folder. */
  readonly checked: boolean;
  readonly listBusy: boolean;
  readonly planBusy: boolean;
  /** The plan this reader has open. */
  readonly opened: { tool: PlanningTool; key: string; row: PlanRow } | null;
  /** Offer the frame's context as it is now: on every paint, and before a reply is accepted. */
  observe(): RetireReason | null;
  /** Read the list of a folder. */
  show(directory: string | null): void;
  close(): void;
  /** The frame's caches were reset (another account, store or binding). */
  retire(): void;
  dispose(): void;
  /** Close the open plan and keep the list. */
  leave(): void;
  refreshList(): void;
  /** Read the open plan once more; `asked` says once what came of it. */
  refreshPlan(asked: boolean): void;
  /** What the last unasked reading of the open plan found done since an earlier one, to be said once; null when that is nothing new. */
  news?(locale: InterfaceLanguage): string | null;
  /** Open a listed plan; false when it is not listed. */
  openRow(tool: PlanningTool, key: string): boolean;
  sections(locale: InterfaceLanguage): ToolSection[];
  /** Why the last reading of the list is not whole or could not be made, in one sentence. */
  listProblem(locale: InterfaceLanguage): string | null;
  /** Reading one plan for its card: at most one at a time. */
  readonly cardBusy: boolean;
  /** How many plans were read for their cards since the list was read. */
  readonly cardsAsked: number;
  /** Read a listed plan once for the small map on its card; false when there is nothing to ask, or it was asked since the list was read. */
  readCard(tool: PlanningTool, key: string): boolean;
  /** Other tools of this reader may be wanted now: it reads the list again when one of them was not asked for. */
  widen?(): void;
  /** Its finished plans are wanted, when they are read on demand. */
  openFold?(): void;
  renderPlan(locale: InterfaceLanguage, frame: PlanFrame): HTMLElement;
  beforePaint?(): void;
  /** The frame attached its paint; true when the reader moved focus. */
  afterPaint(root: HTMLElement): boolean;
}
