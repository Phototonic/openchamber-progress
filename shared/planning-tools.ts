// Which planning tools the listed folders use: one POST route, for the menus to leave out what nobody uses. It says only that
// a folder or a plan of the tool is there, never what is in it. The rules in words are in docs/contracts.md, "Planning tools in use".
import { OPENSPEC_LIMITS, isAbsolutePathText } from './openspec.ts';

/** Tools whose plans are read straight from their files (shared/project-plans.ts). A service knows them when it advertises that reading. */
export const FILE_PLAN_TOOLS = ['speckit', 'superpowers', 'omo', 'slim', 'gsd'] as const;
export const PLANNING_TOOLS = ['openspec', 'beads', ...FILE_PLAN_TOOLS] as const;
export type PlanningTool = typeof PLANNING_TOOLS[number];

export const PLANNING_TOOLS_ROUTE = '/v1/planning-tools';
/** Ready health advertises `{ planningTools: 1 }`; protocol and schema stay 2. */
export const PLANNING_TOOLS_HEALTH_FLAG = 'planningTools' as const;
export const PLANNING_TOOLS_FLAG_REVISION = 1 as const;
export const planningToolsEnabled = (health: { readonly planningTools?: unknown } | null | undefined): boolean => health?.planningTools === PLANNING_TOOLS_FLAG_REVISION;

export const PLANNING_TOOLS_LIMITS = { directories: 64, directoryChars: OPENSPEC_LIMITS.directoryChars, requestDeadlineMs: 3_000 } as const;

export interface PlanningToolsRequest {
  directories: string[];
  /** Only these are looked for. */
  tools: PlanningTool[];
  /** Superpowers plans in the places of `SUPERPOWERS_ELSEWHERE` count too: the interface can show them (shared/project-plans.ts). */
  elsewhere?: true;
}
/** For each tool asked for, the places in `directories` of the folders that use it. A reply names no folder. */
export interface PlanningToolsReply { used: Partial<Record<PlanningTool, number[]>> }

const isRec = (value: unknown): value is Record<string, unknown> => typeof value === 'object' && value !== null && !Array.isArray(value);
const onlyKeys = (value: Record<string, unknown>, keys: readonly string[]): boolean => Object.keys(value).every(key => keys.includes(key));
export const isPlanningDirectory = (value: unknown): value is string =>
  typeof value === 'string' && value.length > 0 && value.length <= PLANNING_TOOLS_LIMITS.directoryChars && !value.includes('\0') && isAbsolutePathText(value);
const isTool = (value: unknown): value is PlanningTool => (PLANNING_TOOLS as readonly unknown[]).includes(value);

/** The parsed JSON body as the service reads it, or null. The 16 KiB request limit is the server's. */
export function parsePlanningToolsRequest(body: unknown): PlanningToolsRequest | null {
  if (!isRec(body) || !onlyKeys(body, ['directories', 'tools', 'elsewhere'])) return null;
  const { directories, tools, elsewhere } = body;
  if (elsewhere !== undefined && elsewhere !== true) return null;
  if (!Array.isArray(directories) || directories.length === 0 || directories.length > PLANNING_TOOLS_LIMITS.directories || !directories.every(isPlanningDirectory)) return null;
  if (!Array.isArray(tools) || tools.length === 0 || !tools.every(isTool) || new Set(tools).size !== tools.length) return null;
  return { directories: [...directories], tools: [...tools], ...(elsewhere ? { elsewhere } : {}) };
}

/** The reply as the interface reads it: exactly the tools it asked for, each with places of its own request. Null when it is anything else. */
export function parsePlanningToolsReply(value: unknown, request: PlanningToolsRequest): PlanningToolsReply | null {
  if (!isRec(value) || !isRec(value.used)) return null;
  const used: PlanningToolsReply['used'] = {};
  for (const tool of request.tools) {
    const places = value.used[tool];
    if (!Array.isArray(places) || !places.every((place, n) => Number.isSafeInteger(place) && place >= 0 && place < request.directories.length && (n === 0 || place > places[n - 1]))) return null;
    used[tool] = [...places];
  }
  return onlyKeys(value.used, request.tools) ? { used } : null;
}
