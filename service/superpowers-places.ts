// Superpowers plans outside its own folder: which files of a fixed list of places begin the way each of its plans must. It reads
// the beginnings of possible plans only, through the confined reader of service/openspec-root.ts, and is quiet about a folder that
// is missing or linked and about a file that cannot be read: it may be anyone's. Both the list (service/project-plans.ts) and the
// look for Automatic (service/planning-tools.ts) use it. The rules in words are in docs/contracts.md, "Project plan reading".
import { PROJECT_PLAN_LIMITS, SUPERPOWERS_ELSEWHERE, planPlaceOf, type PlanPlace } from '../shared/project-plans.ts';
import { isRelativeFor, listFolder, locate, readConfined, type FsDialect } from './openspec-root.ts';
import { isSuperpowersPlan, namesSuperpowers } from './project-plans-formats.ts';

/** The header of a plan stands within so many bytes. */
const HEAD_BYTES = 4096;

export interface PlanSearch {
  /** Beginnings read, in all places together and in each of them. */
  heads: number; each?: number;
  /** No other beginning is read after this moment. */
  until: number;
  /** Stop at the first plan. */
  first?: boolean;
  places?: readonly PlanPlace[];
}
export interface FoundPlan { path: string; place: PlanPlace; /** When the file last changed. */ at: number }

/** Whether a text in a folder that is not the tool's alone is one of its plans. In its own older folder any of its skills will do. */
export const isPlanOf = (place: PlanPlace, text: string): boolean => (SUPERPOWERS_ELSEWHERE.includes(place) ? isSuperpowersPlan : namesSuperpowers)(text);

/** When the file last changed, if it begins as a plan of this place does; null for any other file and for one that cannot be read. */
async function planAt(d: FsDialect, base: string, path: string, place: PlanPlace): Promise<number | null> {
  let at = 0;
  const got = await readConfined(d, base, path.split('/'), HEAD_BYTES, 'head', stat => { at = Math.max(0, Math.floor(stat.modifiedMs)); });
  if (got.state !== 'read' || got.bytes.includes(0)) return null;
  // A character that the cut went through is left out; anything else that is not UTF-8 is no text.
  try { return isPlanOf(place, new TextDecoder('utf-8', { fatal: true }).decode(got.bytes, { stream: got.truncated })) ? at : null; } catch { return null; }
}
export const beginsAsPlan = async (d: FsDialect, base: string, path: string, place: PlanPlace): Promise<boolean> => await planAt(d, base, path, place) !== null;

/** The plans in these places. `cut` names the folders that were not looked through to their end; empty stands for the project folder. */
export async function findSuperpowersPlans(d: FsDialect, base: string, { heads, each = heads, until, first = false, places = SUPERPOWERS_ELSEWHERE }: PlanSearch): Promise<{ found: FoundPlan[]; cut: string[] }> {
  const found: FoundPlan[] = [], cut = new Set<string>();
  let left = heads;
  for (const place of places) {
    if (Date.now() >= until) { cut.add(place.folder); continue; }
    const at = await locate(d, base, place.folder.split('/'), 'directory');
    const listed = at.ok ? await listFolder(d, at.target, at.stats[at.stats.length - 1]!, PROJECT_PLAN_LIMITS.folderEntries) : null;
    if (!listed?.ok) continue;
    if (!listed.complete) cut.add(place.folder);
    let here = each;
    // Most names begin with a date: the newest come first.
    for (const { name, kind } of listed.entries.reverse()) {
      const path = place.folder === '' ? name : `${place.folder}/${name}`;
      if (kind !== 'file' || planPlaceOf(place.tool, path) !== place || !isRelativeFor(d.flavor, path)) continue;
      if (left <= 0 || here <= 0 || Date.now() >= until) { cut.add(place.folder); break; }
      left--; here--;
      const changed = await planAt(d, base, path, place);
      if (changed === null) continue;
      found.push({ path, place, at: changed });
      if (first) return { found, cut: [...cut] };
    }
  }
  return { found, cut: [...cut] };
}
