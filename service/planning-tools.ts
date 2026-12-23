// Which planning tools a folder uses, for the interface to offer only what is used. It looks at names: the folder each tool
// keeps, and for a linked worktree `.beads` in its main checkout, as the Beads read does. It opens nothing of any tool, starts no process and keeps nothing. The rules in words are in docs/contracts.md, "Planning tools in use".
import { PLANNING_TOOLS_LIMITS, type PlanningTool, type PlanningToolsReply, type PlanningToolsRequest } from '../shared/planning-tools.ts';
import { canonicalFolder, hasBeadsFolder } from './beads-store.ts';
import { nodeDialect, pathOf, type FsDialect } from './openspec-root.ts';

export interface PlanningToolsOptions { dialect?: FsDialect; requestDeadlineMs?: number }
/** Null when the file system did not answer in time. */
export type PlanningToolsCheck = (request: PlanningToolsRequest) => Promise<PlanningToolsReply | null>;

/** Folders looked at together. */
const TOGETHER = 8;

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
    // `specs` and `docs/plans` are common names: alone they say nothing about the tool.
    speckit: has('.specify'), superpowers: has('docs/superpowers/plans'), omo: has('.omo/plans', '.sisyphus/plans'), slim: has('.slim/plans', '.slim/deepwork'), gsd: has('.planning'),
  };

  async function look(request: PlanningToolsRequest, ended: () => boolean): Promise<PlanningToolsReply> {
    const used = Object.fromEntries(request.tools.map(tool => [tool, [] as number[]])) as PlanningToolsReply['used'];
    for (let from = 0; from < request.directories.length && !ended(); from += TOGETHER) {
      await Promise.all(request.directories.slice(from, from + TOGETHER).map(async (directory, n) => {
        const folder = await canonicalFolder(d, directory);
        // A folder that is gone or cannot be looked at shows no use: neither view could read it.
        if (folder !== null) for (const tool of request.tools) if (await uses[tool](folder).catch(() => false)) used[tool]!.push(from + n);
      }));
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
