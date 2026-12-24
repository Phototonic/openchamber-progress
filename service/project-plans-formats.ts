// How the plan files of Spec Kit, Superpowers, Oh My OpenAgent, OmO-Slim and GSD Core become the one shape of
// shared/project-plans.ts. Pure text in, plain values out: no file system, no clock, no tool is run. The rules in words are in
// docs/contracts.md, "Project plan reading".
//
// One rule holds for all of them: a prerequisite counts only where the file names it by its id. An order, a phase, a wave or a
// mark such as [P] never becomes one, and wording that is more than ids is passed on as wording.
//
// The text may be 256 KiB of anything, and it is read on the service's own thread, where no deadline can interrupt it. So the
// work must grow with its length alone: no pattern may start again inside a run it has just failed on (`\s+` before `.*$`, or
// `[-.]+$`), and no row may be compared with every other row or column.
//
// Provenance: which checkboxes of an Oh My OpenAgent plan count follows that project's own checklist rules; it was written
// independently and no upstream text is copied.
import { createHash } from 'node:crypto';
import { ARCHIVE_DATE_PREFIX, capText, isOpenSpecName, trimTail } from '../shared/openspec.ts';
import {
  PROJECT_PLAN_LIMITS as L, PROJECT_PLAN_TEXT as T,
  type ProjectItemEvidence, type ProjectItemKind, type ProjectItemState, type ProjectPlanCounts, type ProjectPlanDetail, type ProjectPlanItem, type ProjectPlanPass, type ProjectPlanStep, type ProjectVerification, type ProjectWorkState,
} from '../shared/project-plans.ts';

/** What one plan's text says. The facade adds where it was found and what the tool records beside it. */
export interface PlanContent {
  title: string | null; goal: string | null; dependsOn: string | null; openspec: string | null;
  groups: string[]; items: ProjectPlanItem[]; counts: ProjectPlanCounts;
  /** False when a limit left something out. */
  complete: boolean;
  /** Of a Deepwork progress file only. */
  pass?: ProjectPlanPass;
}

interface RawItem {
  label: string | null; title: string; kind: ProjectItemKind; group: string | null; state: ProjectItemState; evidence: ProjectItemEvidence;
  steps: ProjectPlanStep[]; parallel: boolean; story: string | null; wave: number | null;
  /** Ids named as prerequisites, as written. */
  refs: string[]; waitText: string | null; details: ProjectPlanDetail[];
}
const raw = (label: string | null, title: string, state: ProjectItemState, evidence: ProjectItemEvidence): RawItem =>
  ({ label, title, kind: 'task', group: null, state, evidence, steps: [], parallel: false, story: null, wave: null, refs: [], waitText: null, details: [] });

// ---------------------------------------------------------------------------------------------
// Text
// ---------------------------------------------------------------------------------------------

/** One clean line: control, direction and line-separator characters become spaces and bold marks go. */
const tidy = (text: string): string => text.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}]/gu, ' ').replaceAll('**', '').replace(/\s+/g, ' ').trim();
const clean = (text: string, cap: number): string => capText(tidy(text), cap).text;
/** Null for nothing, or for a placeholder of the tool's own template. */
const said = (text: string | undefined, cap: number): string | null => { const line = clean(text ?? '', cap); return line === '' || /^(?:\[[^\]]*\]|<[^>]*>)$/.test(line) ? null : line; };

/** A heading without its closing marks. */
function headingText(text: string): string {
  let end = text.length;
  while (end > 0 && text[end - 1] === '#') end--;
  return end === 0 ? '' : end < text.length && /[ \t]/.test(text[end - 1]!) ? text.slice(0, end).trimEnd() : text;
}
/** A separator inside a line would end the match of every pattern below. */
const oneLine = (line: string): string => line.replace(/[\r\u2028\u2029]/g, ' ');
interface Line { text: string; /** Marks of a heading, or 0. */ level: number; heading: string }
/** The lines outside fenced code. HTML comments are left out too, unless `comments`. */
function linesOf(text: string, comments = false): Line[] {
  const found: Line[] = [];
  let fence: { mark: string; run: number } | null = null, inside = false;
  for (const original of text.split(/\r?\n/)) {
    let line = oneLine(original);
    const run = /^[ \t]{0,3}(`{3,}|~{3,})(.*)$/.exec(line);
    if (fence) { if (run && run[1]![0] === fence.mark && run[1]!.length >= fence.run && run[2]!.trim() === '') fence = null; continue; }
    if (!comments) {
      let at = 0, kept = '';
      if (inside) { const end = line.indexOf('-->'); if (end < 0) continue; at = end + 3; inside = false; }
      for (let start = line.indexOf('<!--', at); start >= 0; start = line.indexOf('<!--', at)) {
        kept += line.slice(at, start);
        const end = line.indexOf('-->', start + 4);
        if (end < 0) { at = line.length; inside = true; break; }
        at = end + 3;
      }
      line = kept + line.slice(at);
    }
    if (run && !(run[1]![0] === '`' && run[2]!.includes('`'))) { fence = { mark: run[1]![0]!, run: run[1]!.length }; continue; }
    const level = /^ {0,3}(#{1,6})[ \t]/.exec(line)?.[1]!.length ?? 0;
    found.push({ text: line, level, heading: level ? headingText(line.trim().slice(level).trim()) : '' });
  }
  return found;
}
const firstTitle = (lines: readonly Line[]): string | null => {
  const title = said(lines.find(line => line.level === 1)?.heading, T.title);
  return title && (said(title.replace(/^Tasks:\s*/i, '').replace(/\s+(?:[-–—]\s+)?(?:Implementation|Work) Plan$/i, ''), T.title) ?? title);
};
/** The value of a `**Name:** value` or `Name: value` line. */
function named(lines: readonly Line[], name: string): string | null {
  const pattern = new RegExp(`^\\s*(?:[-*>]\\s+)?\\*{0,2}${name}\\*{0,2}\\s*:\\s*\\*{0,2}\\s*(.+)$`, 'i');
  for (const line of lines) { const found = pattern.exec(line.text); if (found) return said(found[1], T.goal); }
  return null;
}
interface Checkbox { indent: number; mark: 'open' | 'done' | 'stopped'; text: string }
function checkbox(line: string): Checkbox | null {
  const found = /^([ \t]*)[-*+][ \t]+\[([ xX~])\][ \t]+(\S.*)$/.exec(line);
  return found && { indent: found[1]!.replaceAll('\t', '    ').length, mark: found[2] === ' ' ? 'open' : found[2] === '~' ? 'stopped' : 'done', text: found[3]! };
}
const step = (box: Checkbox): ProjectPlanStep => ({ text: clean(box.text, T.step), done: box.mark === 'done', person: false });

/** The OpenSpec change a text names by its folder, when it names exactly one. */
function openspecOf(text: string): string | null {
  const names = new Set<string>();
  for (const [, archive, entry] of text.matchAll(/\bopenspec\/changes\/(archive\/)?([A-Za-z0-9][A-Za-z0-9._-]*)/g)) {
    const name = trimTail(archive ? entry!.replace(ARCHIVE_DATE_PREFIX, '') : entry!, '.-');
    if (name !== 'archive' && isOpenSpecName(name)) names.add(name);
  }
  return names.size === 1 ? [...names][0]! : null;
}

// ---------------------------------------------------------------------------------------------
// Prerequisites
// ---------------------------------------------------------------------------------------------

const NOTHING = /^(?:<[^>]*>|none|nothing|no (?:dependencies|prerequisites|blockers)|n\/a|na|[-–—]+|\[\]|no|can start immediately)?[.\s]*$/i;
const FILLER = /\b(?:tasks?|todos?|units?|components?|plans?|and|all|of)\b|[&+,;/#[\]`"'.]/gi;
/** Numbers a range such as T010-T014 may stand for, and all the ranges of one text together. */
const RANGE = 50, RANGES = L.itemsPerPlan;
/**
 * The ids in a prerequisite text. `id` finds one id. A reason in brackets is left out. When something other than ids is left,
 * the text is more than a list: its wording is kept beside whatever ids it names.
 */
function prerequisites(source: string, id: RegExp): { refs: string[]; text: string | null } {
  const whole = tidy(source), text = whole.replace(/\([^()]*\)/g, ' ');
  if (NOTHING.test(text.trim())) return { refs: [], text: null };
  // The whole of an id counts: U1.3 is not U1.
  const refs: string[] = [], pattern = new RegExp(`(?<![\\w.-])(?:${id.source})(?![\\w-]|\\.\\w)`, id.flags.includes('i') ? 'gi' : 'g');
  let written = 0;
  const spread = text.replace(new RegExp(`(?<![\\w.-])(${id.source})\\s*(?:-|–|—|\\.\\.|\\bto\\b|\\bthrough\\b)\\s*(${id.source})(?![\\w-]|\\.\\w)`, pattern.flags), (all, from: string, to: string) => {
    const a = /^(\D*)(\d+)$/.exec(from), b = /^(\D*)(\d+)$/.exec(to);
    if (!a || !b || a[1]!.toLowerCase() !== b[1]!.toLowerCase()) return all;
    const first = Number(a[2]), last = Number(b[2]);
    if (last <= first || last - first > RANGE || written > RANGES) return all;
    written += last - first + 1;
    return Array.from({ length: last - first + 1 }, (_, n) => a[1] + String(first + n).padStart(a[2]!.length, '0')).join(', ');
  });
  const rest = spread.replace(pattern, found => { refs.push(found); return ' '; }).replace(FILLER, ' ').trim();
  return { refs: [...new Set(refs)], text: rest === '' && refs.length ? null : clean(whole, T.wait) };
}

// ---------------------------------------------------------------------------------------------
// The one shape
// ---------------------------------------------------------------------------------------------

function finish(found: readonly RawItem[], more: Partial<Pick<PlanContent, 'title' | 'goal' | 'dependsOn' | 'openspec'>> = {}): PlanContent {
  let complete = found.length <= L.itemsPerPlan;
  const kept = found.slice(0, L.itemsPerPlan), groups: string[] = [], places = new Map<string, number>(), times = new Map<string, number>();
  const keys = kept.map(item => {
    // The same id with another title is other work; two alike are told apart by their order.
    const base = createHash('sha256').update(JSON.stringify([item.kind, item.label, tidy(item.title)])).digest('base64url').slice(0, 22), n = (times.get(base) ?? 0) + 1;
    times.set(base, n);
    return n === 1 ? base : `${base}.${n}`;
  });
  // An id given twice names nothing for certain, also when one of the two is past the limit.
  const byLabel = new Map<string, string | null>();
  found.forEach((item, n) => { if (item.label !== null) { const label = item.label.toLowerCase(); byLabel.set(label, byLabel.has(label) ? null : keys[n] ?? null); } });
  const items = kept.map((item, n): ProjectPlanItem => {
    const waits = new Set<string>(), unresolved = new Set<string>();
    for (const ref of item.refs) {
      const key = byLabel.get(ref.toLowerCase());
      // One more than the limit is enough to know that some are left out.
      if (key && key !== keys[n]) waits.add(key); else if (unresolved.size <= L.waitsPerItem) unresolved.add(clean(ref, T.label));
    }
    const name = item.group === null ? '' : clean(item.group, T.group);
    let group: number | null = null;
    if (name !== '') {
      group = places.get(name) ?? null;
      if (group === null && groups.length < L.groupsPerPlan) { group = groups.push(name) - 1; places.set(name, group); }
      if (group === null) complete = false;
    }
    if (item.steps.length > L.stepsPerItem || item.details.length > L.detailsPerItem || waits.size > L.waitsPerItem || unresolved.size > L.waitsPerItem) complete = false;
    return {
      key: keys[n]!, label: item.label === null ? null : clean(item.label, T.label), title: clean(item.title, T.title), kind: item.kind, group, state: item.state, evidence: item.evidence,
      steps: item.steps.slice(0, L.stepsPerItem), stepsTotal: item.steps.length, stepsDone: item.steps.filter(at => at.done).length,
      parallel: item.parallel, story: item.story, wave: item.wave, waits: [...waits].slice(0, L.waitsPerItem), unresolved: [...unresolved].slice(0, L.waitsPerItem), waitText: item.waitText,
      details: item.details.slice(0, L.detailsPerItem),
    };
  });
  const count = (state: ProjectItemState) => found.filter(item => item.state === state).length;
  return {
    title: null, goal: null, dependsOn: null, openspec: null, ...more, groups, items, complete,
    counts: { total: found.length, done: count('done'), stopped: count('stopped'), unknown: count('unknown') },
  };
}

// ---------------------------------------------------------------------------------------------
// Spec Kit: specs/<feature>/tasks.md
// ---------------------------------------------------------------------------------------------

const SPECKIT_ID = /T\d{1,6}[a-z]?/, SPECKIT_LABEL = /^(?:\*\*)?(T\d{1,6}[a-z]?)(?:\*\*)?(?=[\s:.]|$)[:.]?\s*/;
export function readSpecKitTasks(text: string): PlanContent {
  const lines = linesOf(text), items: RawItem[] = [], found: { box: Checkbox; group: string | null; steps: ProjectPlanStep[]; more: string[] }[] = [];
  let group: string | null = null, last: (typeof found)[number] | null = null, open = false;
  for (const line of lines) {
    if (line.level) { if (line.level <= 2) group = line.level === 2 ? line.heading : null; last = null; open = false; continue; }
    const box = checkbox(line.text);
    // The text of a task may go on over the next lines.
    if (!box) { if (open && line.text.trim() !== '' && !/^\s*(?:[-*+>|]|\d{1,9}[.)]\s)/.test(line.text)) last!.more.push(line.text); else open = false; continue; }
    // A box below a task that has no id of its own is a step of it.
    if (last && box.indent > last.box.indent && !SPECKIT_LABEL.test(box.text)) { last.steps.push(step(box)); open = false; continue; }
    found.push(last = { box, group, steps: [], more: [] });
    open = true;
  }
  for (const { box, group, steps, more } of found) {
    let rest = [box.text, ...more].join(' ');
    const label = SPECKIT_LABEL.exec(rest);
    if (label) rest = rest.slice(label[0].length);
    const item = raw(label?.[1] ?? null, '', box.mark, 'checkbox');
    item.steps = steps;
    for (let mark = /^\[([^\]]*)\]\s*/.exec(rest); mark && /^(?:P|US\d+)$/i.test(mark[1]!); mark = /^\[([^\]]*)\]\s*/.exec(rest)) {
      if (/^p$/i.test(mark[1]!)) item.parallel = true; else item.story = mark[1]!.toUpperCase();
      rest = rest.slice(mark[0].length);
    }
    const clause = /\(\s*depends?\s+(?:up)?on:?\s+([^\s()][^()]*)?\)/i.exec(rest) ?? /(?:^|[\s,;:—–-])depends?\s+(?:up)?on:?\s+((?:[^();.]|\.(?!\s|$))*)/i.exec(rest);
    if (clause) {
      const named = prerequisites(clause[1] ?? '', SPECKIT_ID);
      item.refs = named.refs; item.waitText = named.text;
      // A clause of ids alone is shown as links; other wording stays in the title too.
      if (named.text === null) {
        const after = rest.slice(clause.index + clause[0].length).trim();
        rest = rest.slice(0, clause.index).trimEnd().replace(/[\s,;:—–-]{1,8}$/, '') + (after === '' || /^[.,;)]/.test(after) ? '' : ' ') + after;
      }
    }
    item.title = rest.trim() || label?.[1] || box.text;
    item.group = group;
    items.push(item);
  }
  return finish(items, { title: firstTitle(lines), openspec: openspecOf(text) });
}
/** `.specify/feature.json`: the feature folder Spec Kit works on now, as written. */
export function readSpecKitCurrent(text: string): string | null {
  const value = objectOf(text)?.feature_directory;
  return typeof value === 'string' && value !== '' ? value : null;
}

// ---------------------------------------------------------------------------------------------
// Superpowers: docs/superpowers/plans/<date>-<name>.md and .superpowers/sdd/<name>/progress.md
// ---------------------------------------------------------------------------------------------

/** Its plans tell the agent which of its skills to use. In a folder other tools use too, only that makes a file one of them. */
export const namesSuperpowers = (text: string): boolean => /\bsuperpowers:[a-z][a-z-]+/.test(text.slice(0, 4096));
/** The two skills that carry out a plan. The header that every plan must begin with has always named one of them; a note about Superpowers may name any skill. */
export const isSuperpowersPlan = (text: string): boolean => /\bsuperpowers:(?:executing-plans|subagent-driven-development)\b/.test(text.slice(0, 4096));
/** Its own record of a run: which plan, as written, and the ids of the tasks it calls complete, in small letters. */
export interface SuperpowersLedger { plan: string; done: Set<string>; /** It names more tasks than a plan can have here; the rest is left out. */ cut: boolean }
const LEDGER = '# SDD ledger — plan:';
/** `.superpowers/sdd/<name>/progress.md`. Only its first line says whose record it is; without that it is nobody's. */
export function readSuperpowersLedger(text: string): SuperpowersLedger | null {
  const lines = text.split(/\r?\n/), plan = lines[0]!.startsWith(LEDGER) ? lines[0]!.slice(LEDGER.length).trim() : '';
  if (plan === '') return null;
  // Every other line, such as one about a round of fixes, says nothing of a whole task.
  const done = new Set<string>();
  for (const line of lines) {
    const id = /^(?:[-*] )?Task ([A-Za-z0-9]{1,16}(?:\.[A-Za-z0-9]{1,16}){0,8}): complete\b/.exec(line)?.[1]!.toLowerCase();
    if (id === undefined || done.has(id)) continue;
    if (done.size === L.itemsPerPlan) return { plan, done, cut: true };
    done.add(id);
  }
  return { plan, done, cut: false };
}
/** The headings that hold tasks. A plan's header ends with sections of its own, such as "Global Constraints", which hold none. */
const SUPERPOWERS_GROUP = /^(?:Chunk|Phase|Wave|Stage|Part|Milestone|Batch|Group)(?:\s+[A-Za-z0-9]|\s*[:—–-])/;
/**
 * `ledger` is the record of this plan's run, when there is one. The tool never asks its agents to tick a box, so a plan without
 * a record and without any ticked step says nothing of its progress: its tasks are not known, and its steps have no state.
 */
export function readSuperpowersPlan(text: string, ledger: SuperpowersLedger | null = null): PlanContent {
  const lines = linesOf(text), items: RawItem[] = [], loose: RawItem[] = [];
  let task: { item: RawItem; level: number } | null = null, group: string | null = null, files: string[] | null = null;
  /** The group that `Task N` is in: it goes on below headings of a deeper level that are none. */
  let part: { name: string; level: number } | null = null;
  const close = () => { if (task && files?.length) task.item.details.push({ name: 'Files', text: clean(files.join('; '), T.detail) }); files = null; };
  for (const line of lines) {
    if (line.level) {
      const found = line.level > 1 ? /^Task\s+([A-Za-z]?\d+(?:\.\d+)*[a-z]?)\s*(?:[:.)—–-]\s*(.*))?$/i.exec(line.heading) : null;
      if (found) { close(); const item = raw(found[1]!, found[2] || line.heading, 'unknown', 'none'); item.group = part?.name ?? null; items.push(item); task = { item, level: line.level }; }
      else if (task && line.level > task.level) close();
      else {
        close(); task = null; group = line.level > 1 ? line.heading : null;
        if (group !== null && SUPERPOWERS_GROUP.test(group)) part = { name: group, level: line.level }; else if (part && line.level <= part.level) part = null;
      }
      continue;
    }
    const box = checkbox(line.text);
    if (task && !box) {
      if (/^\s*\*\*Files:?\*\*:?\s*$/i.test(line.text)) files = [];
      else if (files) { const entry = /^\s*[-*]\s+(\S.*)$/.exec(line.text); if (entry) files.push(entry[1]!); else if (line.text.trim() !== '') close(); }
    }
    if (!box) continue;
    if (task) { close(); task.item.steps.push(step(box)); }
    else if (box.indent === 0) { const item = raw(null, box.text, box.mark, 'checkbox'); item.group = group; loose.push(item); }
  }
  close();
  // Only boxes of tasks: a ticked list elsewhere, such as the author's own review of the plan, is not their progress.
  const ticked = items.some(item => item.steps.some(at => at.done)), times = new Map<string, number>();
  for (const { label } of items) times.set(label!.toLowerCase(), (times.get(label!.toLowerCase()) ?? 0) + 1);
  for (const item of items) {
    const id = item.label!.toLowerCase(), some = item.steps.some(at => at.done), all = some && item.steps.every(at => at.done);
    const byLedger = ledger !== null && !all && times.get(id) === 1;
    if (byLedger) { const done = ledger.done.has(id); if (done || !ledger.cut) { item.state = done ? 'done' : 'open'; item.evidence = 'status'; } }
    // Without a record, one ticked box shows that boxes are kept here. With one, an id of two tasks has only its own boxes.
    else if (ledger ? some : ticked && item.steps.length) { item.state = all ? 'done' : 'open'; item.evidence = 'steps'; }
    // Boxes that nobody ticks have no state, and those of a task that the record calls done would say that it is not.
    if (!ticked || item.state === 'unknown' || (item.state === 'done' && !all)) for (const at of item.steps) at.done = null;
  }
  return finish(items.length ? items : loose, { title: firstTitle(lines), goal: named(lines, 'Goal'), openspec: openspecOf(text) });
}

// ---------------------------------------------------------------------------------------------
// Oh My OpenAgent: .omo/plans/<name>.md and .omo/boulder.json
// ---------------------------------------------------------------------------------------------

const OMO_ID = /(?:T?[1-9]\d*(?:\.[1-9]\d*[a-z]?)?|[FH][1-9]\d*(?:\.[1-9]\d*[a-z]?)?)/i;
const OMO_ROW = new RegExp(`^(?:task\\s+|todo\\s+)?(${OMO_ID.source})\\b`, 'i');
const OMO_LABEL = { todo: /^([1-9]\d*|T[1-9]\d*(?:\.[1-9]\d*[a-z]?)?)(?:\.[ \t]+|[ \t]+(?:[-—][ \t]+)?)(.+)$/i, final: /^([FH][1-9]\d*(?:\.[1-9]\d*[a-z]?)?)(?:\.[ \t]+|[ \t]+(?:[-—][ \t]+)?)(.+)$/i } as const;
const stateOf = (box: Checkbox): ProjectItemState => box.mark;
export function readOmoPlan(text: string): PlanContent {
  // Its own checklist does not leave comments out, so neither does this one.
  const lines = linesOf(text, true);
  /** Tasks whose own lines say what they wait for, also when that is nothing. */
  const stated = new Set<RawItem>();
  const collect = (structured: boolean): RawItem[] => {
    const items: RawItem[] = [];
    let section: 'todo' | 'final' | null = null, group: string | null = null, current: RawItem | null = null, open: ProjectPlanDetail | null = null, margin: { depth: number; list: boolean } | null = null;
    for (const line of lines) {
      if (line.level) {
        if (line.level <= 2) {
          group = line.level === 2 ? line.heading : null; current = null; open = null;
          section = line.level === 2 && /^TODOs$/i.test(line.heading) ? 'todo' : line.level === 2 && /^Final Verification Wave$/i.test(line.heading) ? 'final' : null;
        }
        continue;
      }
      const box = checkbox(line.text);
      if (box && box.indent === 0) {
        open = null;
        const label = structured ? section && OMO_LABEL[section].exec(box.text) : OMO_LABEL.todo.exec(box.text) ?? OMO_LABEL.final.exec(box.text);
        if (structured && !label) { current = null; continue; }
        current = raw(label ? label[1]! : null, label ? label[2]! : box.text, stateOf(box), 'checkbox');
        current.group = group; margin = null;
        if (section === 'final') current.kind = 'verification';
        items.push(current);
        continue;
      }
      if (!current) continue;
      if (box) { open = null; current.steps.push(step(box)); continue; }
      const body = line.text.trim();
      if (body === '') { open = null; continue; }
      if (!/^[ \t]/.test(line.text)) { current = null; continue; }
      // Only a field of its own says what a task waits for, not an instruction that has the same words in it.
      const order = /^(?:[-*]\s+)?\**(Can (?:Run In )?Parallel|Parallel Group|Paralleli[sz]ation|Blocks|Blocked By|Sequential)\b\**\s*:/i.exec(body);
      if (order) {
        open = null;
        const wave = /\bWave\s+(\d{1,4})\b/i.exec(body), blocked = /\bBlocked By\b\**\s*:?\**\s*([^|]*)/i.exec(body);
        if (wave) current.wave = Number(wave[1]);
        if (/\bCan (?:Run In )?Parallel\b\**\s*:\**\s*yes\b/i.test(body)) current.parallel = true;
        if (blocked) { const named = prerequisites(blocked[1]!, OMO_ID); current.refs = named.refs; current.waitText = named.text; if (/^[^<\s]/.test(tidy(blocked[1]!))) stated.add(current); }
        continue;
      }
      // The template explains some names in brackets, at more length than a name has.
      const detail = /^(?:[-*]\s+)?\*{0,2}([A-Z](?:[^:*|`]{1,80}?|[^:*|`()]{1,80}\([^:*|`()]{0,300}\)))\*{0,2}\s*:\*{0,2}\s*(.*)$/.exec(body);
      const depth = /^[ \t]*/.exec(line.text)![0].replaceAll('\t', '    ').length;
      const list = /^[-*]\s/.test(body);
      if (detail) margin ??= { depth, list };
      // Below a heading of its own, a list belongs to that heading.
      if (detail && depth <= margin!.depth && (margin!.list || !list)) { open = { name: clean(detail[1]!.replace(/\s*\([^)]*\)?$/, ''), T.detailName), text: detail[2]! }; current.details.push(open); }
      else if (open && open.text.length < T.detail) open.text += ` ${body}`;
    }
    for (const item of items) item.details = item.details.map(at => ({ name: at.name, text: clean(at.text, T.detail) })).filter(at => at.text !== '');
    return items;
  };
  const sections = lines.some(line => line.level === 2 && /^(?:TODOs|Final Verification Wave)$/i.test(line.heading));
  const structured = sections ? collect(true) : [], items = structured.length ? structured : collect(false);
  // The dependency table fills in for tasks whose own lines do not say.
  const byLabel = new Map<string, RawItem>();
  for (const item of items) { const label = item.label?.toLowerCase(); if (label !== undefined && !byLabel.has(label)) byLabel.set(label, item); }
  for (const table of tablesOf(lines)) {
    const id = table.head.findIndex(name => /^(?:todos?|tasks?|id|#)$/i.test(name)), needs = table.head.findIndex(name => /^(?:depends on|blocked by)\b/i.test(name));
    if (id < 0 || needs < 0) continue;
    for (const row of table.rows) {
      const label = OMO_ROW.exec(tidy(row[id] ?? ''))?.[1]?.toLowerCase(), item = label && byLabel.get(label);
      if (!item || stated.has(item) || item.refs.length || item.waitText !== null) continue;
      const named = prerequisites(row[needs] ?? '', OMO_ID);
      item.refs = named.refs; item.waitText = named.text;
    }
  }
  // These plans write `T3` for task 3, and the other way round.
  const labels = new Set(items.map(item => item.label?.toLowerCase()));
  for (const item of items) item.refs = item.refs.map(ref => { const other = /^t/i.test(ref) ? ref.slice(1) : `T${ref}`; return !labels.has(ref.toLowerCase()) && labels.has(other.toLowerCase()) ? other : ref; });
  return finish(items, { title: firstTitle(lines), goal: named(lines, 'What you[’\']ll get'), openspec: openspecOf(text) });
}

export interface OmoWork { plan: string; state: ProjectWorkState; sessions: string[]; worktree: string | null; current: boolean }
/** `boulder.json`: the works it records, the newest form and the older one alike. Paths are as written. */
export function readOmoWorks(text: string): OmoWork[] {
  const file = objectOf(text);
  if (!file) return [];
  const works = record(file.works), entries = works ? Object.entries(works) : [['', file] as [string, unknown]];
  const found: OmoWork[] = [];
  for (const [id, value] of entries.slice(0, 500)) {
    const work = record(value);
    if (!work || typeof work.active_plan !== 'string' || work.active_plan === '') continue;
    // A run without a state was written before there were any: it was being worked on.
    const state = work.status === undefined ? 'active' : (['active', 'paused', 'completed', 'abandoned'] as const).find(name => name === work.status) ?? 'other';
    const sessions = (Array.isArray(work.session_ids) ? work.session_ids : []).flatMap(at => {
      const name = typeof at === 'string' ? at.replace(/^opencode:/, '') : '';
      return /^ses_[A-Za-z0-9]{1,100}$/.test(name) ? [name] : [];
    });
    found.push({ plan: work.active_plan, state, sessions: [...new Set(sessions)].slice(-L.sessionsPerPlan), worktree: typeof work.worktree_path === 'string' && work.worktree_path !== '' ? work.worktree_path : null, current: works ? id === file.active_work_id : true });
  }
  return found;
}

// ---------------------------------------------------------------------------------------------
// OmO-Slim: .slim/plans/<name>.md and .slim/deepwork/<name>/progress.md
// ---------------------------------------------------------------------------------------------

interface Table { head: string[]; rows: string[][]; group: string | null }
function tablesOf(lines: readonly Line[]): Table[] {
  const cells = (text: string): string[] | null => {
    const line = text.trim();
    if (!line.includes('|')) return null;
    const parts: string[] = [];
    let cell = '', code = false;
    for (let n = 0; n < line.length; n++) {
      if (line[n] === '\\' && line[n + 1] === '|') { cell += '|'; n++; continue; }
      if (line[n] === '`') code = !code;
      if (line[n] === '|' && !code) { parts.push(cell.trim()); cell = ''; } else cell += line[n];
    }
    parts.push(cell.trim());
    if (line.startsWith('|')) parts.shift();
    if (line.endsWith('|') && !line.endsWith('\\|')) parts.pop();
    return parts;
  };
  const tables: Table[] = [];
  let group: string | null = null;
  for (let n = 0; n < lines.length; n++) {
    if (lines[n]!.level) { group = lines[n]!.level > 1 ? lines[n]!.heading : null; continue; }
    const head = cells(lines[n]!.text), rule = head && lines[n + 1] ? cells(lines[n + 1]!.text) : null;
    if (!head || !rule || rule.length !== head.length || !rule.every(at => /^:?-+:?$/.test(at))) continue;
    const table: Table = { head: head.map(tidy), rows: [], group };
    for (n += 2; n < lines.length && !lines[n]!.level; n++) { const row = cells(lines[n]!.text); if (!row) break; table.rows.push(row); }
    n--;
    tables.push(table);
  }
  return tables;
}
/** A text as a pattern that matches only itself. */
const literal = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const SLIM_FIRST = /^(?:#(?!\w)|(?:ids?|units?|components?|tasks?|work units?)\b)/i, SLIM_NEEDS = /^(?:(?:output\s+)?prereq(?:uisite)?s?|needs|depends|dependencies|blocked by)\b/i;
export function readSlimPlan(text: string): PlanContent {
  const lines = linesOf(text), about = { title: firstTitle(lines), goal: named(lines, 'Goal'), openspec: openspecOf(text) };
  const table = tablesOf(lines).find(at => SLIM_FIRST.test(at.head[0] ?? '') && at.head.some((name, n) => n > 0 && SLIM_NEEDS.test(name)));
  if (!table) return finish([], about);
  const needs = table.head.findIndex((name, n) => n > 0 && SLIM_NEEDS.test(name)), status = table.head.findIndex((name, n) => n > 0 && /^(?:status|state|done)$/i.test(name));
  const titled = table.head.findIndex((name, n) => n > 0 && n !== needs && n !== status && /^(?:outcome|title|name|description|goal|unit|component|task|deliverable)\b/i.test(name));
  const rows = table.rows.flatMap(row => {
    const first = tidy((row[0] ?? '').replaceAll('`', '')), split = /^([A-Za-z]{0,8}[-.]?\d+(?:[.-]\d+)*[a-z]?|[A-Za-z][A-Za-z0-9_-]*)(?:\s*[:.—–-]\s+|\s+|$)(.*)$/.exec(first);
    // The first column may be a name of several words: then the whole of it is the id.
    const numbered = split && (/\d/.test(split[1]!) || split[2] === '');
    return first === '' ? [] : [{ row, label: numbered ? split[1]! : first, rest: numbered ? split[2]! : '' }];
  });
  // The names become alternatives of one pattern, so there are only as many as the plan has items. A pattern has a greatest
  // length too: what is longer than a title is a text, which no other row names.
  const labels = [...new Set(rows.slice(0, L.itemsPerPlan).map(at => at.label))].filter(at => at.length <= T.title).sort((a, b) => b.length - a.length), known = new Set(rows.map(at => at.label.toLowerCase()));
  // Ids of one form (U1, U1.2, 3, …) are one pattern, however many there are. It also finds the ids of that form
  // that the table does not have, so that a wrong one is said and not lost.
  const FORM = /^((?:[A-Za-z]+[-.]?)?)\d+(?:\.\d+)*[a-z]?$/;
  const escaped = labels.filter(at => !FORM.test(at)).map(literal);
  const forms = [...new Set(labels.flatMap(at => FORM.exec(at)?.[1] ?? []))].sort((a, b) => b.length - a.length).map(at => `${literal(at)}\\d+(?:\\.\\d+)*[a-z]?`);
  const id = new RegExp([...escaped, ...forms].join('|') || '(?!)', 'i');
  return finish(rows.map(({ row, label, rest }, at) => {
    const word = status < 0 ? '' : tidy(row[status] ?? '').toLowerCase(), state = word === '' ? 'unknown'
      : /^(?:done|completed?|finished|passed|merged|yes|x|\[x\]|✅|✓|✔)/.test(word) ? 'done' : /^(?:blocked|halted|failed|stopped|\[~\])/.test(word) ? 'stopped'
      : /^(?:open|to ?do|pending|planned|not (?:started|done)|queued|ready|waiting|in[ -]progress|active|running|started|no|\[ ?\])/.test(word) ? 'open' : 'unknown';
    const item = raw(label, rest || (titled < 0 ? '' : row[titled] ?? '') || label, state, state === 'unknown' ? 'none' : 'status');
    // A row past the limit is only counted.
    if (at >= L.itemsPerPlan) return item;
    const named = prerequisites(row[needs] ?? '', id);
    // In a sentence, a bare number that is no id of the table is only a number.
    item.refs = named.text === null ? named.refs : named.refs.filter(ref => !/^\d/.test(ref) || known.has(ref.toLowerCase()));
    item.waitText = named.text; item.group = table.group;
    // The cells a row has, not the columns of its table; one detail more than the limit shows that some are left out.
    for (let n = 1; n < Math.min(row.length, table.head.length) && item.details.length <= L.detailsPerItem; n++) {
      if (n !== needs && !(n === titled && !rest) && tidy(row[n]!) !== '') item.details.push({ name: clean(table.head[n]!, T.detailName), text: clean(row[n]!, T.detail) });
    }
    return item;
  }), about);
}
/** `.slim/deepwork/<session>.md`: which work a session is on, and whether it is finished. */
export function readSlimRouter(text: string): { slug: string; state: ProjectWorkState } | null {
  const slug = /^[ \t]*(?:[-*][ \t]+)?`?slug`?:[ \t]*`?([^\s`]+)`?[ \t]*$/m.exec(text)?.[1], state = /^[ \t]*(?:[-*][ \t]+)?`?status`?:[ \t]*`?([a-z_-]+)/mi.exec(text)?.[1]?.toLowerCase();
  return slug ? { slug, state: state === 'active' ? 'active' : state === 'completed' ? 'completed' : 'other' } : null;
}

// A Deepwork progress file is a page of prose without a template, written over as the work goes on. What it says of its pass and
// its next step is passed on in its own words. A lane is only a name in it: no box and no word there says whether it was accepted.

/** Longer than any text that is passed on, so that a shortened one still ends in the mark. */
const SLIM_LINE = 4096;
/** The most lanes that are kept of one file. */
const SLIM_LANES = 4 * L.itemsPerPlan;
/** A line as it is compared: without its list mark, checkbox, bold marks and backticks. */
const slimWords = (text: string): string => tidy(text).replace(/^(?:[-*+>]|\d{1,3}[.)])(?: |$)/, '').replace(/^\[[ xX~]\] /, '').replaceAll('`', '').trim();
const SLIM_FIELD = /^(status|current pass|pass|(?:pass (?:\d{1,3} )?)?goal|next(?: steps?| actions?| up)?|(?:pass \d{1,3} )?(?:(?:running|active|current|open) )?lanes|constraints|decisions|constraints (?:and|&) decisions|references|known issues|blockers?)( ?\([^()]{0,80}\))?(?: ?: ?(.*))?$/i;
const SLIM_PASS = /^pass (\d{1,3})(?![\w.]*\w| goal\b| (?:(?:running|active|current|open) )?lanes\b)/i;
const SLIM_LANE = /^lane (?:[a-z]|[a-z]?\d{1,3}[a-z]?)(?: ?\([^()]{0,200}\))?(?: ?: ?| [-–—]{1,2} )\S/i;
/** What says that there are none, or speaks of all of them at once, names no lane. */
const SLIM_NO_LANES = /^[(_*]*(?:(?:none|n\/a|(?:no|all)(?: [\p{L}\d]+){0,2} lanes?)(?![\p{L}\p{N}-])|nothing(?=$|[).,;:(_*]| [-–—]| (?:is )?(?:right|running|active|open|now|yet|left|at|in flight)\b)|[-–—]+$)/iu;
/** A name that needs the next part of its line beside it: `@fixer`, `A`, `2`, `Lane A (@fixer)`. */
const SLIM_BARE = /^(?:lane )?#?(?:[a-z]|[a-z]?\d{1,3}[a-z]?)?(?: ?\(?@[\w.-]+\)?)?$/i;

const SLIM_STATES = new Set(('running active done complete completed finished accepted approved rejected pending queued blocked waiting failed failing passed passing merged ready dispatched launched started ' +
  'stopped paused cancelled canceled aborted reconciled reviewed verified landed shipped idle todo wip open closed').split(' '));
const SLIM_STATE_PAIRS = new Set(['in progress', 'in review', 'under review', 'in flight', 'on hold', 'to do']);
const SLIM_LINKS = new Set('is are was has been being now still currently not yet all'.split(' '));
/** The passes a status names: one that it says is over is not the current one, and two joined by a word or a mark are both named. */
const SLIM_STATUS_PASS = /(\bafter )?\bpass (\d{1,3})(?![\d.]*\w)(?: ?(?:and|&|to|or|→|->) ?(\d{1,3})\b|[-–](\d{1,3})\b)?( ?[:,(–—-]? ?(?:(?:is|was|are|were|has|have|been|now|already|all|fully) ){0,4}(?:done|completed?|finished|accepted|approved|committed|merged|shipped)\b)?/gi;
/** The part of a name before it says how far the work is: that changes from one writing to the next, and the name must not. */
function beforeState(text: string, inside: boolean): string {
  let kept = '';
  for (const [n, piece] of text.split(/([,;] )/).entries()) {
    if (n % 2) continue;
    const words = piece.split(' '), plain = words.map(word => word.toLowerCase().replace(/[^\p{L}]/gu, ''));
    const stateAt = (at: number): boolean => SLIM_STATES.has(plain[at] ?? '') || SLIM_STATE_PAIRS.has(`${plain[at]} ${plain[at + 1]}`);
    let first = 0, end = words.length;
    while (first < end && SLIM_LINKS.has(plain[first]!)) first++;
    if ((n > 0 || inside) && (/^\d/.test(piece) || stateAt(first))) break;
    // `running now` is the same state as `running`; without a state before it, such a word belongs to the name.
    let last = end;
    while (last > 0 && SLIM_LINKS.has(plain[last - 1]!)) last--;
    if (SLIM_STATE_PAIRS.has(`${plain[last - 2]} ${plain[last - 1]}`) || SLIM_STATES.has(plain[last - 1] ?? '')) end = last;
    if (SLIM_STATE_PAIRS.has(`${plain[end - 2]} ${plain[end - 1]}`)) end -= 2; else if (SLIM_STATES.has(plain[end - 1]!)) end--;
    if (end < words.length) while (end > 0 && SLIM_LINKS.has(plain[end - 1]!)) end--;
    kept += (n > 0 && end > 0 ? ', ' : '') + words.slice(0, end).join(' ');
    if (end < words.length) break;
  }
  return trimTail(kept.trim(), ',;:. ');
}
/** The name of a lane or pass: its line up to the first colon or dash, and the next part too where that names nothing yet. */
function slimName(line: string): string {
  const text = tidy(line.replace(/^[\p{So}\ufe0f ]+/u, '').replace(/\(([^()]*)\)|\[([^[\]]*)\]/g, (all, round?: string, square?: string) => {
    const kept = beforeState((round ?? square!).split(/: | [-–—]{1,2} /)[0]!, true);
    return kept === '' ? '' : `${all[0]}${kept}${all.at(-1)}`;
  }));
  const parts = text.split(/(: | [-–—]{1,2} )/);
  let name = '';
  for (let n = 0; n < parts.length; n += 2) {
    const part = beforeState(parts[n]!, false);
    if (part === '') { if (name === '') continue; break; }
    name += name === '' ? part : parts[n - 1]! + part;
    if (!SLIM_BARE.test(part)) break;
  }
  return name.replace(/^\(([^()]*)\)$/, '$1');
}

/** A number or a word about the state alone names no lane. */
const namesLane = (line: string): boolean => !/^\d*$/.test(slimName(line));

/** One statement of the file: its own line, and that with the deeper lines below it. */
interface Said { line: string; text: string }
const saying = (line: string): Said => ({ line, text: line });
/** A line that goes on follows as it is; a point of its own is set apart. */
const more = (said: Said, words: string, point: boolean): void => { if (said.text.length < SLIM_LINE) said.text += `${point || /^[\p{L}\p{N} ]{1,40}: /u.test(words) ? '; ' : ' '}${words}`; };
export function readSlimProgress(text: string): PlanContent {
  const lines = linesOf(text), passes = new Map<number, Said>();
  /** `under`: the pass whose heading, or whose own line, it stands below. */
  const fields: { kind: 'status' | 'pass' | 'goal' | 'pass goal' | 'next'; pass: number | null; under: number | null; said: Said }[] = [];
  /** `form`: below a label, on a line of its own, or all of them on one line. `said` is null where the file says that there are none. */
  /** `more`: how many lanes of the same line follow it that are only counted. */
  const lanes: { form: 0 | 1 | 2; name: string; under: number | null; said: Said | null; more?: number }[] = [];
  /** Those of every pass and form together. Past the limit they are dropped, and the reading is not complete. */
  let dropped = false;
  const add = (lane: (typeof lanes)[number]): void => { if (lanes.length < SLIM_LANES) lanes.push(lane); else dropped = true; };
  let here = null as { pass: number; level: number; indent: number } | null;
  let need: { kind: string; put(words: string): void } | null = null;
  /** `gap`: the last line was blank. The next one tells whether the list goes on. */
  interface Section { name: string; under: number | null; indent: number | null; list: boolean; gap: boolean; last: Said | null }
  let section = null as Section | null;
  /** A lane that is a heading holds all that stands below it: a goal or a next step there is the lane's own. */
  let laneHead = null as { level: number; said: Said } | null;
  /** Below constraints, decisions, references, known issues or blockers, a list may speak of any pass or lane. */
  let aside: { heading: boolean; indent: number; list: boolean; /** Its value is on its own line, so a list after a blank line is another one. */ told: boolean } | null = null;
  /** What deeper lines belong to. It answers whether it took the line. Those of a point (`list`) go on after a blank line. */
  let owner: { indent: number; list: boolean; take(words: string, list: boolean): boolean } | null = null;

  for (const line of lines) {
    const whole = slimWords(line.level ? line.heading : line.text), words = whole.slice(0, SLIM_LINE);
    if (words === '' || /^[-*_=]{3,}$/.test(words)) {
      if (words !== '' || !owner?.list) owner = null;
      if (section !== null && section.indent !== null) { if (words === '' && section.list) section.gap = true; else section = null; }
      if (aside && aside.told && !aside.list) aside = null;
      continue;
    }
    const indent = line.level ? 0 : /^[ \t]*/.exec(line.text)![0].replaceAll('\t', '    ').length, list = !line.level && /^\s*(?:[-*+]|\d{1,3}[.)])[ \t]/.test(line.text);
    if (owner && !line.level && indent > owner.indent) { if (owner.take(words, list)) continue; } else owner = null;
    if (here && (line.level ? line.level <= here.level || here.level === 0 : here.level === 0 && indent <= here.indent)) here = null;
    const under: number | null = here?.pass ?? null;
    if (laneHead && line.level && line.level <= laneHead.level) laneHead = null;
    if (laneHead) { more(laneHead.said, words, list || line.level > 0); continue; }
    const open = section;
    if (open?.gap) {
      if (!line.level && indent > open.indent!) { if (open.last) more(open.last, words, list); continue; }
      if (list && indent === open.indent) open.gap = false; else section = null;
    }
    if (aside) {
      // Its points are its own, whatever they look like. A point beside one that is a label is not.
      if (indent > aside.indent || (list && !aside.list)) continue;
      if (line.level || !aside.heading) aside = null;
    }

    const found = SLIM_FIELD.exec(words), label = found?.[1]!.toLowerCase() ?? '', value = found?.[3] ?? '', lanesLabel = label.endsWith('lanes');
    const kind = label === '' ? null : label === 'status' ? 'status' : lanesLabel ? 'lanes' : label === 'goal' ? 'goal' : label.endsWith('goal') ? 'pass goal' : label.startsWith('next') ? 'next' : label.endsWith('pass') ? 'pass' : 'aside';
    if (found && kind !== null && (found[3] !== undefined || line.level) && (!found[2] || kind === 'lanes' || kind === 'aside') && (label !== 'pass' || /^[\p{L}\p{N}]/u.test(value))) {
      need = section = owner = null;
      aside = kind === 'aside' ? { heading: line.level > 0, indent, list, told: value !== '' && !line.level } : null;
      if (kind === 'aside') continue;
      if (kind === 'lanes') {
        const of = /\d+/.exec(label), whose: number | null = of ? Number(of[0]) : under;
        // A number alone only counts them.
        if (value === '' || /^\d+$/.test(value)) section = { name: found[1]!, under: whose, indent: null, list: false, gap: false, last: null };
        else if (SLIM_NO_LANES.test(value)) add({ form: 2, name: found[1]!, under: whose, said: null });
        // The line is taken apart before any lane is cut, and one at a time: past the limit they are only counted.
        else for (let from = words.length - value.length, kept = 0; from <= whole.length;) {
          const mark = whole.indexOf(';', from), end = mark < 0 ? whole.length : mark;
          if (dropped) break;
          if (kept === L.itemsPerPlan) { if (end > from) { const last = lanes.at(-1)!; last.more = (last.more ?? 0) + 1; } }
          else { const part = whole.slice(from, end).trim().slice(0, SLIM_LINE); if (namesLane(part)) { add({ form: 2, name: found[1]!, under: whose, said: saying(part) }); kept++; } }
          from = end + 1;
        }
        continue;
      }
      const number = /\d+/.exec(label), put = (words: string) => {
        const said = saying(words);
        fields.push({ kind, pass: number ? Number(number[0]) : null, under, said });
        owner = { indent, list, take: (added, listed) => { if (listed || SLIM_FIELD.test(added) || SLIM_PASS.test(added) || SLIM_LANE.test(added)) return false; more(said, added, false); return true; } };
      };
      if (value !== '') put(value); else need = { kind, put };
      continue;
    }

    const pass = SLIM_PASS.exec(words);
    if (need && (!line.level || (pass && need.kind === 'pass'))) { const { put } = need; need = null; put(words); if (!pass) continue; }
    if (pass && (line.level || (indent < 2 && !(section && list)))) {
      const number = Number(pass[1]), said = saying(words);
      if (!passes.has(number)) passes.set(number, said);
      need = section = null;
      here = { pass: number, level: line.level, indent };
      if (!line.level) owner = { indent, list, take: (added, listed) => { if (listed || SLIM_FIELD.test(added) || SLIM_LANE.test(added)) return false; more(said, added, false); return true; } };
      continue;
    }
    if (line.level) need = section = null;
    const lane = (form: 0 | 1, name: string, whose: number | null): Said => {
      const said = saying(words);
      add({ form, name, under: whose, said });
      if (!line.level) owner = { indent, list, take: (added, listed) => { more(said, added, listed); return true; } };
      return said;
    };
    if (section) {
      const at = section;
      if (words.startsWith('|') || (at.list && !list)) section = null;
      // A sentence that leads to the list is no lane.
      else if (!list && words.endsWith(':')) continue;
      else {
        if (SLIM_NO_LANES.test(words)) add({ form: 0, name: at.name, under: at.under, said: null }); else if (namesLane(words)) at.last = lane(0, at.name, at.under);
        at.indent ??= indent; at.list ||= list;
        continue;
      }
    }
    if (SLIM_LANE.test(words)) { const said = lane(1, words.slice(0, 4), under); if (line.level) laneHead = { level: line.level, said }; }
  }

  const numberOf = (words: string): number | null => { const at = /^(?:pass )?#?(\d{1,3})(?![\w.]*\w)/i.exec(words); return at && Number(at[1]); };
  const field = (kind: string, mine: (at: (typeof fields)[number]) => boolean): string | null => { const at = fields.find(at => at.kind === kind && mine(at)); return at ? said(at.said.text, T.goal) : null; };
  const unlessNone = (words: string | null): string | null => words === null || NOTHING.test(words) ? null : words;
  const written = field('pass', () => true), stated = unlessNone(written), states = new Map<number, boolean>();
  for (const [, after, first, second, other, over] of (field('status', at => at.under === null) ?? '').matchAll(SLIM_STATUS_PASS)) for (const number of [first, second ?? other]) if (number !== undefined) states.set(Number(number), !after && !over);
  const only = passes.size === 1 ? [...passes.keys()][0]! : null, [seen, running] = states.size === 1 ? [...states][0]! : [null, false];
  // Never the first or the last of several: which one is current is only what the file says.
  const current = written !== null ? stated === null ? null : numberOf(stated) : seen !== null && (running || seen === only) ? seen : states.size === 0 ? only : null;
  const named = current === null ? null : said(passes.get(current)?.text ?? `Pass ${current}`, T.goal);
  const pass: ProjectPlanPass = {
    name: stated !== null && !/^(?:pass )?#?\d{1,3}$/i.test(stated) ? stated : named,
    goal: unlessNone((current === null ? null : field('pass goal', at => at.pass === current)) ?? field('pass goal', at => at.pass === null && (at.under === null || at.under === current))
      ?? (current === null ? null : field('goal', at => at.under === current)) ?? (current === null && passes.size === 0 ? field('pass goal', () => true) : null)),
    next: unlessNone(field('next', at => at.under === null || at.under === current)),
  };

  const mine = lanes.filter(at => at.under === null || current === null || at.under === current), none = mine.some(at => at.said === null);
  const shown = ([0, 1, 2] as const).map(form => none && form === 1 ? [] : mine.filter(at => at.form === form && at.said !== null)).find(at => at.length) ?? [];
  let items = shown.map(({ name, said }, at): RawItem => {
    // A lane past the limit is only counted.
    if (at >= L.itemsPerPlan) return raw(null, '', 'unknown', 'none');
    const item = raw(null, slimName(said!.line) || said!.line, 'unknown', 'none');
    item.details = [{ name: clean(name, T.detailName), text: clean(said!.text, T.detail) }];
    return item;
  });
  const counted = shown.reduce((sum, { more = 0 }) => sum + more, 0), goals = new Map<number, string>();
  for (const { kind, pass: of, under, said: { text } } of fields) { const number = kind === 'pass goal' ? of ?? under : kind === 'goal' ? under : null, goal = said(text, T.goal); if (number !== null && goal !== null && !goals.has(number)) goals.set(number, goal); }
  if (!items.length && passes.size > 1) items = [...passes].map(([number, said]) => {
    const label = said.line.slice(0, SLIM_PASS.exec(said.line)![0].length), title = slimName(said.line.slice(label.length).replace(/^ ?(?:of|\/) ?\d{1,3}\b/i, '').replace(/^[ :.–—-]+/, ''));
    const item = raw(title === '' ? null : label, title || label, 'unknown', 'none'), goal = goals.get(number);
    item.details = [{ name: 'Pass', text: clean(said.text, T.detail) }, ...(goal === undefined ? [] : [{ name: 'Goal', text: goal }])];
    return item;
  });
  const content = finish(items, { title: firstTitle(lines), goal: field('goal', at => at.under === null) ?? field('pass goal', at => at.pass === null) ?? pass.goal, openspec: openspecOf(text) });
  const { counts, complete } = content;
  return { ...content, counts: { ...counts, total: counts.total + counted, unknown: counts.unknown + counted }, complete: complete && counted === 0 && !dropped, pass };
}
/** The file of a finished run begins with this line, and the head that named the run may be gone. An open one says nothing: it may be old. */
export const isSlimFinished = (text: string): boolean => /^\s*(?:---\s+)?(?:[-*][ \t]+)?[*`]{0,3}status[*`]{0,3}:[*`]{0,3}[ \t]*[*`]{0,3}completed\b(?![^\r\n]*\b(?:pass|lane)\b)/i.test(text.slice(0, 200));

// ---------------------------------------------------------------------------------------------
// GSD Core: .planning/phases/<phase>/
// ---------------------------------------------------------------------------------------------

/** The top-level keys of a leading `---` block: words, and lists written either way. Anything else in it is left alone. */
export function frontmatter(text: string): Map<string, string | string[]> {
  const keys = new Map<string, string | string[]>(), lines = text.split(/\r?\n/);
  if (lines[0]?.trim() !== '---') return keys;
  const bare = (value: string): string => { const quoted = /^(["'])(.*?)\1/.exec(value); if (quoted) return quoted[2]!; const comment = value.search(/\s#/); return (comment < 0 ? value : value.slice(0, comment)).trim(); };
  let open: string[] | null = null;
  for (const line of lines.slice(1).map(oneLine)) {
    if (line.trim() === '---') return keys;
    const entry = /^\s*-\s+(.*)$/.exec(line);
    if (entry) { open?.push(bare(entry[1]!)); continue; }
    if (/^\s/.test(line) || line.trim() === '' || line.startsWith('#')) continue;
    const pair = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    open = null;
    if (!pair) continue;
    const value = pair[2]!, list = /^\[(.*?)\]/.exec(value);
    if (list) keys.set(pair[1]!, list[1]!.split(',').map(at => bare(at.trim())).filter(at => at !== ''));
    else if (value === '' || value.startsWith('#')) { open = []; keys.set(pair[1]!, open); }
    else keys.set(pair[1]!, bare(value));
  }
  // The block never ended: it is not one.
  return new Map();
}
/** The text after such a block. In the block, `#` starts a comment and not a heading. */
function afterFrontmatter(text: string): string {
  const lines = text.split(/\r?\n/), end = lines[0]!.trim() === '---' ? lines.findIndex((line, n) => n > 0 && line.trim() === '---') : -1;
  return end < 0 ? text : lines.slice(end + 1).join('\n');
}
const word = (keys: Map<string, string | string[]>, name: string): string => { const value = keys.get(name); return typeof value === 'string' ? value : ''; };

/** The project's code, which GSD puts before a number (`CK-03`). It is in capitals: `notes-2-x` is a name, not a phase. */
const GSD_CODE = '(?:[A-Z][A-Z0-9_]*-)?';
/** The number of a phase: `3`, `03`, `2.1` or `12A`. */
const GSD_NUMBER = '\\d+[A-Za-z]?(?:\\.\\d+)*';
const GSD_PLAN_ID = `${GSD_NUMBER}-\\d+[A-Za-z]?`;
/** The files of a phase. The first group is the plan's id, and a name may follow it: `01-02-accounts-PLAN.md`. */
export interface GsdFiles { plan: RegExp; summary: RegExp; /** The report of the phase itself, never that of one of its plans. */ verification: RegExp }
// The code is in capitals only, the rest of the name in any case.
const eitherCase = (text: string): string => text.replace(/[A-Z]/g, at => `[${at}${at.toLowerCase()}]`);
const gsdEnding = (word: string): string => `-${eitherCase(word)}\\.[Mm][Dd]$`;
function gsdForms(plan: string): Pick<GsdFiles, 'plan' | 'summary'> {
  const numbered = (word: string) => new RegExp(`^${GSD_CODE}(${plan})(?:-[A-Za-z0-9._-]+?)?${gsdEnding(word)}`);
  return { plan: numbered('PLAN'), summary: numbered('SUMMARY') };
}
const GSD_FILES = gsdForms(GSD_PLAN_ID);
/** There a plan's id is all the numbers its file starts with. Cut after two, every plan of the folder would have the same. */
const GSD_MILESTONE_RUN = '\\d+(?:-\\d{2}[A-Za-z]?(?:\\.\\d+)*)+';
const GSD_MILESTONE_FILES = gsdForms(GSD_MILESTONE_RUN);
/**
 * `GSD-03-04-01-zeta`: the first number is a milestone, so no single one of them is the phase. Such a folder goes by its own name.
 * `CK-03-24-hour-clock` has the same form, and nothing in it says which of the two is meant.
 */
const GSD_MILESTONE = new RegExp(`^[A-Z][A-Z0-9_]*-(${GSD_MILESTONE_RUN})(?:-|$)`);
const GSD_FOLDER = new RegExp(`^${GSD_CODE}(${GSD_NUMBER})(?:-|$)`);
/** The number a phase folder starts with: `02.1` of `02.1-critical-fix`. Null for a folder that is not one. */
export const gsdPhase = (folder: string): string | null => GSD_FOLDER.exec(folder)?.[1] ?? null;
/** The same for `03` and `3`, and for `12a` and `12A`. */
const phaseKey = (number: string): string => number.toUpperCase().replace(/(^|[.-])0+(?=\d)/g, '$1');
/** The number by which the roadmap and the state name the phase of a folder; none for one with a milestone in front. */
const phaseOfFolder = (folder: string): string | null => { const number = GSD_MILESTONE.test(folder) ? null : gsdPhase(folder); return number === null ? null : phaseKey(number); };
/** The forms of the files in a phase folder, which has these. */
export function gsdFiles(folder: string, files: readonly string[]): GsdFiles {
  const run = GSD_MILESTONE.exec(folder)?.[1], forms = run === undefined ? GSD_FILES : GSD_MILESTONE_FILES;
  let own = phaseKey(run ?? gsdPhase(folder) ?? '');
  // Of `CK-03-24-hour-clock` the 24 is in the name when the folder has a plan 03-01: then `03-24` is a plan too, not the phase.
  const ids = run === undefined ? [] : files.flatMap(name => { const id = forms.plan.exec(name)?.[1]; return id === undefined ? [] : [phaseKey(id)]; });
  for (let cut = own.lastIndexOf('-'); cut > 0 && ids.some(id => id.startsWith(own.slice(0, cut + 1)) && id !== own && !id.startsWith(`${own}-`)); cut = own.lastIndexOf('-')) own = own.slice(0, cut);
  // The number may have other noughts in front than the folder's, and its letter the other case.
  const number = eitherCase(own.replaceAll('.', '\\.').replace(/\d+/g, '0*$&'));
  return { ...forms, verification: new RegExp(`^${GSD_CODE}${number}${gsdEnding('VERIFICATION')}`) };
}
const GSD_CODED = new RegExp(`^${GSD_CODE}`);
/**
 * The summary of each plan of a folder, by the names alone. Files with other numbers than the folder's, or with two names for one
 * number, may share an id. So a summary with the name of a plan, or the beginning of only one plan's, is that plan's `own`. Any
 * other is there for every plan that has its id.
 */
export function gsdSummaries(forms: GsdFiles, files: readonly string[]): (plan: string) => { file: string; own: boolean } | null {
  const named = (form: RegExp, ending: string) => files.flatMap(file => { const id = form.exec(file)?.[1]; return id === undefined ? [] : [{ file, id: id.toLowerCase(), name: file.slice(0, -ending.length).replace(GSD_CODED, '').toLowerCase() }]; });
  const plans = named(forms.plan, '-PLAN.md'), own = new Map<string, string>(), others = new Map<string, string>();
  for (const { file, id, name } of named(forms.summary, '-SUMMARY.md')) {
    const same = plans.filter(plan => plan.name === name), of = same.length ? same : plans.filter(plan => plan.id === id && plan.name.startsWith(`${name}-`));
    if (of.length !== 1) others.set(id, file); else if (same.length || !own.has(of[0]!.file)) own.set(of[0]!.file, file);
  }
  const ids = new Map(plans.map(plan => [plan.file, plan.id]));
  return plan => { const mine = own.get(plan), other = others.get(ids.get(plan) ?? ''); return mine !== undefined ? { file: mine, own: true } : other !== undefined ? { file: other, own: false } : null; };
}

// `Phase 26 (Cluster B): Title`. A dash before a digit does not end the number: `Phase 2-01` is a phase of milestone 2, not phase 2.
const GSD_HEADING = new RegExp(`^\\W*(?:[Pp]hase|PHASE)\\s+${GSD_CODE}(${GSD_NUMBER})(?:\\s*\\([^)]{0,200}\\))?\\s*(?::|[—–-](?!\\d))\\s*(.+)$`);
const GSD_ROADMAP_PLAN = new RegExp(`^\`?${GSD_CODE}(${GSD_PLAN_ID})(?:-[Pp][Ll][Aa][Nn]\\.[Mm][Dd])?\`?\\s*[:—–-]\\s*(.+)$`);
export interface GsdPhase { title: string; goal: string | null; dependsOn: string | null; plans: Map<string, string> }
/** `ROADMAP.md`: each phase's name, goal and stated dependency, and the short name of each plan. */
export function readGsdRoadmap(text: string): Map<string, GsdPhase> {
  const phases = new Map<string, GsdPhase>();
  let phase: GsdPhase | null = null;
  for (const line of linesOf(text)) {
    if (line.level) {
      const found = GSD_HEADING.exec(line.heading);
      phase = found ? { title: clean(`Phase ${found[1]}: ${found[2]}`, T.title), goal: null, dependsOn: null, plans: new Map() } : null;
      if (found && phase) phases.set(phaseKey(found[1]!), phase);
      continue;
    }
    if (!phase) continue;
    phase.goal ??= named([line], 'Goal');
    phase.dependsOn ??= named([line], 'Depends on');
    const plan = checkbox(line.text), entry = plan && GSD_ROADMAP_PLAN.exec(tidy(plan.text));
    if (entry) phase.plans.set(entry[1]!.toLowerCase(), entry[2]!);
  }
  return phases;
}
export const gsdRoadmapPhase = (roadmap: Map<string, GsdPhase> | null, folder: string): GsdPhase | null => { const key = phaseOfFolder(folder); return key === null ? null : roadmap?.get(key) ?? null; };
/** With `2-01` the second number is matched too: that is a phase of milestone 2, not phase 2. */
const GSD_AT = `${GSD_CODE}(${GSD_NUMBER})\\b(-\\d)?`;
const GSD_CURRENT = new RegExp(`^${GSD_AT}`), GSD_CURRENT_LINE = new RegExp(`^[ \\t]*(?:\\*\\*)?(?:(?:[Cc]urrent|CURRENT) )?(?:[Pp]hase|PHASE):(?:\\*\\*)?[ \\t]*${GSD_AT}`, 'm');
/** `STATE.md`: the number of the phase GSD is on. Null when it is named with its milestone, as the folders of such phases are matched with none. */
export function readGsdCurrent(text: string): string | null {
  const found = GSD_CURRENT.exec(word(frontmatter(text), 'current_phase')) ?? GSD_CURRENT_LINE.exec(text);
  return found === null || found[2] !== undefined ? null : phaseKey(found[1]!);
}
export const isGsdCurrent = (current: string | null, folder: string): boolean => current !== null && phaseOfFolder(folder) === current;
export function readGsdVerification(text: string): ProjectVerification {
  const status = word(frontmatter(text), 'status').toLowerCase();
  return status === 'passed' ? 'passed' : status === 'gaps_found' ? 'gaps' : status === 'human_needed' ? 'person' : 'other';
}

/** A plan file; `summary` is null when it was not written, and not `own` when its name fits other plans too. A file that could not be read has no text. */
export interface GsdPlanFile { id: string; text: string | null; summary: { text: string | null; own?: boolean } | null }
const SHORT_REF = /^(\d+)([a-z]?)$/i;
/** The id at the start of `01-01-auth-hardening`: with a milestone in front, and as everywhere else. */
const GSD_REFS = [GSD_MILESTONE_RUN, GSD_PLAN_ID].map(id => new RegExp(`^${GSD_CODE}(${id})(?=-|$)`));
/** `beyond`: the ids of the plans that were not read. Whether one of them is superseded is not known, so each may share a summary. */
export function readGsdPhase(all: readonly GsdPlanFile[], phase: GsdPhase | null, beyond: readonly string[] = []): PlanContent {
  // Another plan took over the work of a superseded one, which never gets a summary. GSD counts it neither as a plan nor as done.
  const files = all.filter(({ text }) => word(frontmatter(text ?? ''), 'status').toLowerCase() !== 'superseded');
  const names = new Set<string>(), ids = new Set<string>(), shared = new Set<string>();
  for (const { id } of files) { const at = id.toLowerCase(); if (ids.has(at)) shared.add(at); ids.add(at); }
  for (const id of beyond) shared.add(id.toLowerCase());
  /** `02` in a plan of phase 03 is that phase's plan 03-02. */
  const phaseOf = (id: string): string => id.slice(0, id.lastIndexOf('-') + 1);
  const place = (own: string, number: RegExpExecArray): string => `${own}${Number(number[1])}${number[2]!.toLowerCase()}`, places = new Map<string, string>();
  for (const { id } of files) { const own = phaseOf(id), number = SHORT_REF.exec(id.slice(own.length)); if (number && !places.has(place(own, number))) places.set(place(own, number), id); }
  const inPhase = (ref: string, id: string): string => { const number = SHORT_REF.exec(ref), own = phaseOf(id); return number ? places.get(place(own, number)) ?? own + ref : ref; };
  /** A prerequisite is named by the plan's id, which may have the plan's name after it. */
  const named = (ref: string, id: string): string => {
    if (ids.has(ref.toLowerCase())) return ref;
    const cut = GSD_REFS.flatMap(form => form.exec(ref)?.[1] ?? []);
    // Where a third number may belong to the id or to the name, an id that is not in the phase stays as it is written.
    return cut.find(at => ids.has(at.toLowerCase())) ?? (new Set(cut).size === 1 ? cut[0]! : inPhase(ref, id));
  };
  const items = files.map(({ id, text, summary: found }) => {
    // Which of several plans with one id such a summary is about is not known, so it finishes none of them.
    const summary = found !== null && !found.own && shared.has(id.toLowerCase()) ? { text: null } : found;
    const keys = frontmatter(text ?? ''), objective = /<objective>\s*([^<]*)/i.exec(text ?? '')?.[1]?.split(/\r?\n\s*\r?\n/)[0];
    // A blocked summary records that the plan could not be finished, a halted one that it was stopped.
    const stopped = summary !== null && ['halted', 'blocked'].includes(word(frontmatter(summary.text ?? ''), 'status').toLowerCase());
    // A summary is written when a plan was carried out. It says nothing about whether the result is right.
    const item = raw(id, phase?.plans.get(id.toLowerCase()) ?? said(objective, T.title) ?? said(/^#[ \t]+(?:Plan[ \t]+[\w.-]+[ \t]*:[ \t]*)?(.+)$/m.exec(afterFrontmatter(text ?? ''))?.[1], T.title) ?? id, summary === null ? 'open' : summary.text === null ? 'unknown' : stopped ? 'stopped' : 'done', summary === null || summary.text === null ? 'none' : 'summary');
    item.kind = 'plan';
    const wave = Number(word(keys, 'wave'));
    if (word(keys, 'wave') !== '' && Number.isSafeInteger(wave) && wave >= 0) item.wave = wave;
    const needs = keys.get('depends_on'), list = typeof needs === 'string' ? needs.split(',') : needs ?? [];
    item.refs = [...new Set(list.map(at => at.trim().replace(/-PLAN(?:\.md)?$/i, '')).filter(at => !NOTHING.test(at)).map(at => named(at, id)))];
    // Each piece runs from one opening tag to the next, so no text is looked at twice.
    for (const piece of (text ?? '').split(/<task(?=[\s>])/i).slice(1)) {
      const tag = piece.indexOf('>'), end = piece.search(/<\/task>/i);
      if (tag < 0 || end < tag) continue;
      const body = piece.slice(tag + 1, end), options = body.search(/<options?[\s>]/i);
      // The options of a decision have names of their own.
      const name = /<name>([^<]*)/i.exec(options < 0 ? body : body.slice(0, options))?.[1] ?? /<(?:decision|what-built|action)>([^<]*)/i.exec(body)?.[1] ?? '';
      item.steps.push({ text: clean(tidy(name).replace(/^Task \d+ ?: ?/i, ''), T.step) || '…', done: null, person: /\stype\s*=\s*["']checkpoint/i.test(piece.slice(0, tag)) });
    }
    for (const [key, name] of [['files_modified', 'Files'], ['requirements', 'Requirements']] as const) { const value = keys.get(key), listed = Array.isArray(value) ? value.join('; ') : value ?? ''; if (listed) item.details.push({ name, text: clean(listed, T.detail) }); }
    for (const change of (text ?? '').matchAll(/\bopenspec\/changes\/[A-Za-z0-9._/-]+/g)) names.add(change[0]);
    return item;
  });
  return finish(items, { title: phase?.title ?? null, goal: phase?.goal ?? null, dependsOn: phase && !NOTHING.test((phase.dependsOn ?? '').replace(/\(.*\)/, '')) ? phase.dependsOn : null, openspec: openspecOf([...names].join('\n')) });
}

// ---------------------------------------------------------------------------------------------

function record(value: unknown): Record<string, unknown> | null { return typeof value === 'object' && value !== null && !Array.isArray(value) ? value as Record<string, unknown> : null; }
function objectOf(text: string): Record<string, unknown> | null { try { return record(JSON.parse(text)); } catch { return null; } }
