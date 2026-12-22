// Whether a folder uses OpenSpec or Beads, for the interface to offer only what is used. It looks at names: `openspec` or
// `.beads` in the folder, and for a linked worktree `.beads` in its main checkout, as the Beads read does. It opens nothing
// of either tool, starts no process and keeps nothing. The rules in words are in docs/contracts.md, "Planning tools in use".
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
  const uses: Record<PlanningTool, (folder: string) => Promise<boolean>> = {
    // A file of that name is not OpenSpec's. A link is: the OpenSpec view then says why it is not read.
    openspec: async folder => { const entry = await d.lstat(pathOf(d.flavor).join(folder, 'openspec')); return entry !== null && entry.kind !== 'file'; },
    beads: folder => hasBeadsFolder(d, folder),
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
