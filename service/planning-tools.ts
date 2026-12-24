// Which planning tools a folder uses, for the interface to offer only what is used. It looks at names: the folder each tool
// keeps, and for a linked worktree `.beads` in its main checkout, as the Beads read does. Only the beginnings of possible Superpowers
// plans are opened, because its plans may lie in folders that anyone may have. It starts no process and keeps nothing. The rules in
// words are in docs/contracts.md, "Planning tools in use".
import { PLANNING_TOOLS_LIMITS, type PlanningTool, type PlanningToolsReply, type PlanningToolsRequest } from '../shared/planning-tools.ts';
import { PLAN_PLACES, SUPERPOWERS_ELSEWHERE } from '../shared/project-plans.ts';
import { canonicalFolder, hasBeadsFolder } from './beads-store.ts';
import { nodeDialect, pathOf, type FsDialect } from './openspec-root.ts';
import { findSuperpowersPlans } from './superpowers-places.ts';

export interface PlanningToolsOptions { dialect?: FsDialect; requestDeadlineMs?: number }
/** Null when the file system did not answer in time. */
export type PlanningToolsCheck = (request: PlanningToolsRequest) => Promise<PlanningToolsReply | null>;

/** Folders looked at together. */
const TOGETHER = 8;
/** Beginnings of possible plans read in one folder, and the part of the request's time all of them may take. */
const HEADS = 40, HEADS_SHARE = 1 / 3;
/** Superpowers' folders that others use too. */
const SHARED = PLAN_PLACES.filter(place => place.tool === 'superpowers' && place.shared);

export function createPlanningToolsCheck(options: PlanningToolsOptions = {}): PlanningToolsCheck {
  const d = options.dialect ?? nodeDialect();
  const deadlineMs = options.requestDeadlineMs ?? PLANNING_TOOLS_LIMITS.requestDeadlineMs;
  // A file of the name is not the tool's. A link is: the reading then says why it is not read.
  const has = (...names: string[]) => async (folder: string): Promise<boolean> => {
    for (const name of names) { const entry = await d.lstat(pathOf(d.flavor).join(folder, ...name.split('/'))); if (entry !== null && entry.kind !== 'file') return true; }
    return false;
  };
  const uses: Record<PlanningTool, (folder: string) => Promise<boolean>> = {
    openspec: has('openspec'),
    beads: folder => hasBeadsFolder(d, folder),
    // `specs` and `docs/plans` are common names: alone they say nothing about the tool. Those of Superpowers are looked into afterwards.
    speckit: has('.specify'), superpowers: has('docs/superpowers/plans'), omo: has('.omo/plans', '.sisyphus/plans'), slim: has('.slim/plans', '.slim/deepwork'), gsd: has('.planning'),
  };

  /** Which of these folders have a Superpowers plan in a folder that others use too. One that was not looked at in time has none, and holds up nobody. */
  async function withPlans(folders: readonly string[], elsewhere: boolean, until: number): Promise<Set<string>> {
    const found = new Set<string>(), rest = [...folders], places = elsewhere ? [...SHARED, ...SUPERPOWERS_ELSEWHERE] : SHARED;
    let timer: ReturnType<typeof setTimeout> | undefined;
    // Each takes the next folder on its own, so that one that does not answer keeps back none but itself.
    const looks = Array.from({ length: TOGETHER }, async () => {
      for (let folder; Date.now() < until && (folder = rest.shift()) !== undefined;) {
        const search = await findSuperpowersPlans(d, folder, { heads: Infinity, each: HEADS, until, first: true, places }).catch(() => null);
        if (search?.found.length) found.add(folder);
      }
    });
    const late = new Promise<void>(resolve => { timer = setTimeout(resolve, Math.max(0, until - Date.now())); });
    try { await Promise.race([Promise.all(looks), late]); } finally { clearTimeout(timer); }
    return new Set(found);
  }

  async function look(request: PlanningToolsRequest, ended: () => boolean): Promise<PlanningToolsReply> {
    const lastMoment = Date.now() + deadlineMs * 0.9, unsure = new Map<number, string>();
    const used = Object.fromEntries(request.tools.map(tool => [tool, [] as number[]])) as PlanningToolsReply['used'];
    for (let from = 0; from < request.directories.length && !ended(); from += TOGETHER) {
      await Promise.all(request.directories.slice(from, from + TOGETHER).map(async (directory, n) => {
        const folder = await canonicalFolder(d, directory);
        // A folder that is gone or cannot be looked at shows no use: neither view could read it.
        if (folder !== null) for (const tool of request.tools) {
          if (await uses[tool](folder).catch(() => false)) used[tool]!.push(from + n);
          else if (tool === 'superpowers') unsure.set(from + n, folder);
        }
      }));
    }
    if (unsure.size && !ended()) {
      const found = await withPlans([...new Set(unsure.values())], request.elsewhere === true, Math.min(Date.now() + deadlineMs * HEADS_SHARE, lastMoment));
      for (const [place, folder] of unsure) if (found.has(folder)) used.superpowers!.push(place);
    }
    for (const places of Object.values(used)) places.sort((a, b) => a - b);
    return { used };
  }

  return async request => {
    let timer: ReturnType<typeof setTimeout> | undefined, over = false;
    const late = new Promise<null>(resolve => { timer = setTimeout(() => { over = true; resolve(null); }, deadlineMs); });
    try { return await Promise.race([look(request, () => over), late]); } finally { clearTimeout(timer); }
  };
}
