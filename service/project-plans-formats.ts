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
  /** Other tasks stand beside these (`ProjectPlanSummary.unread`). */
  unread?: boolean;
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
/**
 * Where the next comment of a line opens, or -1. Inside inline code, from one run of backticks to the next of the same length,
 * `<!--` is text; backticks inside a comment that was left out begin no code. One call goes on where the last one ended.
 */
function commentsOf(line: string): (from: number) => number {
  // Numbers only: one line can be the whole file and hold a run in every second place.
  const runs: number[] = [], sizes: number[] = [], ends: number[] = [], next = new Map<number, number>();
  for (let at = line.indexOf('`'), stop = at; at >= 0; at = line.indexOf('`', stop)) {
    for (stop = at + 1; line.charCodeAt(stop) === 96;) stop++;
    runs.push(at); sizes.push(stop - at);
  }
  for (let n = runs.length - 1; n >= 0; n--) {
    // After a backslash the first one is text. Inside code a backslash is only itself, so any run can end it.
    let slashes = 0;
    while (line[runs[n]! - 1 - slashes] === '\\') slashes++;
    ends[n] = next.get(sizes[n]! - slashes % 2) ?? -1;
    next.set(sizes[n]!, n);
  }
  let run = 0;
  return from => {
    let start = line.indexOf('<!--', from);
    for (; start >= 0 && run < runs.length && runs[run]! < start; run++) {
      const end = ends[run]!;
      if (runs[run]! < from || end < 0) continue;
      run = end;
      if (runs[end]! > start) start = line.indexOf('<!--', runs[end]);
    }
    return start;
  };
}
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
      const opens = line.includes('<!--', at) ? commentsOf(line) : () => -1;
      for (let start = opens(at); start >= 0; start = opens(at)) {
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
/** A wave or phase is an order and not a task, and so are the numbers after it. After one wave, a comma begins something else, and so does ` - ` before a list. */
const NUMBER = String.raw`[#"'\x60]*\d+(?:\.\d+)*(?!\w|\.\w)["'\x60]*`, WORD = String.raw`\s*(?:\b(?:and|or|to|through)\b|[&+/])\s*`, PLACES = ['wave', 'phase', 'group', 'stage', 'round', 'batch'];
const plural = (word: string) => word === 'batch' ? 'batches' : `${word}s`;
/** `8 tasks` is a count, but neither the end of a list, as in `2, 3 tasks`, nor a task that is named, as in `unit 2 tasks`. */
const COUNT = String.raw`(?<![\w.-])\d+\s+others\b|(?<!\d["'\x60]?\s?(?:[,&+/–-]|,?\s?\b(?:and|or|to|through))\s?|\b(?:tasks?|todos?|units?|items?|components?)\s|#)(?<![\w.-])\d+\s+(?:tasks|todos|units|items|minutes|hours|days|weeks|months)\b`;
/** `own`: what the rows of the table are. A number after that word is the id of a row. */
const placesOf = (own: string | null): string => {
  const words = PLACES.filter(word => word !== own);
  return String.raw`\b(?:${words.map(plural).join('|')})\s+${NUMBER}(?:(?:\s*,\s*(?:(?:and|or|&)\s+)?|${WORD}|\s*[-–—]\s*)${NUMBER})*|\b(?:${words.join('|')})\s+${NUMBER}(?:(?:${WORD}|[-–—])${NUMBER}|\s[-–—]\s${NUMBER}(?!\s*[,&–—-]|\s(?:and|or|to|through)\b))*`;
};
const TO = String.raw`\s*(?:-|–|—|\.\.|\bto\b|\bthrough\b)\s*`;
/** What was found in a text stands in it as a number between two characters that no plan uses, so that nothing below reads an id as a word. */
const FOUND = '\uE000\\d+\uE001', QUOTED = String.raw`["'#[\]\x60]*${FOUND}["'\]\x60]*`;
const FOUND_ALL = new RegExp(FOUND, 'g'), FOUND_RANGE = new RegExp(`${FOUND}(?:${TO}${FOUND})?`, 'g');
/** `not T003` and `no code dependency on T003` take out what they name. An id may stand in code, quotes or brackets, and `not [3, 4]` takes out all that the brackets hold. */
const DENIED = new RegExp(String.raw`\b(?:not|no longer|except|instead of|rather than|independent of|no (?:[a-z-]{1,20} ){0,2}dependenc(?:e|y|ies))\s+(?:(?:on|for)\s+)?(?:(?:tasks?|todos?|units?)\s+)?(?:\[[^[\]]*\]|${QUOTED}(?:\s*(?:\bor\b|\bnor\b|\band\b|\bto\b|\bthrough\b|[/–—-])\s*${QUOTED})*)`, 'gi');
/** Where a text goes on to say what other tasks wait for. Every id after it belongs to that. */
const FOR_OTHERS = new RegExp(String.raw`(?<=[,;]\s?)\bblocking\s+(?=${FOUND})|\b(?:(?:un)?blocks?|unlocks|enables|precedes|(?:needed|required)\s+(?:by|for|before))\b[\s:*]*(?:(?:both|all|the|of|tasks?|todos?|units?)\s+){0,3}["'#[\x60]*(?=${FOUND})|\bin parallel (?:with|to)\b|\bparallel (?:with|to)\b|\b(?:alongside|beside|while)\b`, 'i');
interface Prerequisites { refs: string[]; text: string | null; /** Ids written out, repeats too. */ written: number }
/**
 * Reads the ids in a prerequisite text. `id` finds one id. A reason in brackets is left out. When something other than ids is left,
 * the text is more than a list: its wording is kept beside whatever ids it names. The pattern is made once for all texts of a
 * plan, and holds the ids only as one range: with the names of a whole table in them, they are long.
 */
function prerequisitesBy(id: RegExp, own: string | null = null): (source: string) => Prerequisites {
  // The whole of an id counts: U1.3 is not U1. An id of the plan stays one, also when it reads like a place (`Phase 1`) or a word that is looked for (`block-storage`).
  const pattern = new RegExp(String.raw`(?:${COUNT})()|(?<![\w.§-])(${id.source})(?:(${TO})(${id.source}))?(?![\w-]|\.\w)|(?:${placesOf(own)})`, 'gi'), exact = id.flags.includes('i') ? null : new RegExp(`^(?:${id.source})$`);
  return source => {
    const whole = tidy(source), named: string[][] = [];
    // Most cells of a large table say nothing: the long pattern need not look at them.
    if (NOTHING.test(whole)) return { refs: [], text: null, written: 0 };
    let written = 0;
    /** Nothing for an id in the wrong case: it names no task, but `not` takes it out as well. */
    const keep = (ids: string[]) => { written += ids.length; return `\uE000${named.push(ids) - 1}\uE001`; };
    const placed = whole.replace(/[\uE000\uE001]/g, ' ').replace(pattern, (all, count: string | undefined, from: string | undefined, to: string | undefined, last: string | undefined) => {
      if (count !== undefined || from === undefined) return ' (wave) ';
      const mine = (at: string) => !exact || exact.test(at);
      if (to === undefined || last === undefined) return keep(mine(from) ? [from] : []);
      const a = /^(\D*)(\d+)$/.exec(from), b = /^(\D*)(\d+)$/.exec(last), first = Number(a?.[2]), count2 = Number(b?.[2]) - first + 1;
      if (a && b && mine(from) && mine(last) && a[1]!.toLowerCase() === b[1]!.toLowerCase() && count2 > 1 && count2 <= RANGE + 1 && written <= RANGES)
        return keep(Array.from({ length: count2 }, (_, n) => a[1] + String(first + n).padStart(a[2]!.length, '0')));
      // `A–F`, where the ids are single letters.
      if (/^[A-Z]$/.test(from) && /^[A-Z]$/.test(last) && from < last && mine(from) && mine(last)) return keep(Array.from({ length: last.charCodeAt(0) - from.charCodeAt(0) + 1 }, (_, n) => String.fromCharCode(from.charCodeAt(0) + n)));
      // No range: two ids, unless a hyphen makes one word of them.
      return (to.startsWith('-') ? from : keep(mine(from) ? [from] : [])) + to + (to.endsWith('-') ? last : keep(mine(last) ? [last] : []));
    });
    // The tasks of a wave may be named in brackets after it.
    const all = placed.replace(DENIED, ' other ').replace(/\(wave\)\s*(?:(?:tasks?|todos?|units?|items?):?\s*)?\(([^()]*)\)/g, (_, inner: string) => inner.trim() !== '' && inner.replace(FOUND_RANGE, ' ').replace(':', ' ').replace(FILLER, ' ').trim() === '' ? ` wave ${inner} ` : ' wave ')
      .replaceAll('(wave)', ' wave ').replace(/\([^()]*\)/g, ' ');
    if (NOTHING.test(all.trim())) return { refs: [], text: null, written };
    const end = FOR_OTHERS.exec(all)?.index ?? all.length, refs = new Set<string>();
    const rest = all.slice(0, end).replace(FOUND_ALL, at => { const ids = named[Number(at.slice(1, -1))]!; for (const ref of ids) refs.add(ref); return ids.length ? ' ' : ' other '; }).replace(FILLER, ' ').trim();
    return { refs: [...refs], text: rest === '' && refs.size && end === all.length ? null : clean(whole, T.wait), written };
  };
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

const SPECKIT_ID = /T\d{1,6}[a-z]?/, SPECKIT_NEEDS = prerequisitesBy(SPECKIT_ID), SPECKIT_LABEL = /^(?:\*\*)?(T\d{1,6}[a-z]?)(?:\*\*)?(?=[\s:.]|$)[:.]?\s*/;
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
    // "Does not depend on" names no prerequisite.
    const clause = /\(\s*depends?\s+(?:up)?on:?\s+([^\s()][^()]*)?\)/i.exec(rest) ?? /(?:^|(?<=[\s,;:—–-]))depends?(?<!(?:\b(?:not|never|no longer|nothing|none|neither|nor)|n['’]t)\s+(?:(?:directly|strictly|actually|really|currently|itself|yet)\s+)?depends?)\s+(?:up)?on:?\s+((?:[^();.]|\.(?!\s|$))*)/i.exec(rest);
    if (clause) {
      const named = SPECKIT_NEEDS(clause[1] ?? '');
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
const OMO_NEEDS = prerequisitesBy(OMO_ID);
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
        // The wave of the task itself, not of those it blocks or waits for.
        const wave = /\bWave\s+(\d{1,4})\b/i.exec(body.replace(/\bBlock(?:s|ed By)\b[^|]*/gi, '')), blocked = /\bBlocked By\b\**\s*:?\**\s*([^|]*)/i.exec(body);
        if (wave) current.wave = Number(wave[1]);
        if (/\bCan (?:Run In )?Parallel\b\**\s*:\**\s*yes\b/i.test(body)) current.parallel = true;
        if (blocked) { const named = OMO_NEEDS(blocked[1]!); current.refs = named.refs; current.waitText = named.text; if (/^[^<\s]/.test(tidy(blocked[1]!))) stated.add(current); }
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
  // These plans write `T3` for task 3, and the other way round.
  const otherForm = (id: string) => /^t/i.test(id) ? id.slice(1) : `T${id}`;
  const byLabel = new Map<string, RawItem>();
  for (const item of items) { const label = item.label?.toLowerCase(); if (label !== undefined && !byLabel.has(label)) byLabel.set(label, item); }
  // The dependency table fills in for tasks whose own lines do not say. Each range in a row is written out. Past this many
  // ids, which only a file made for it has, rows are left out and the plan is not complete.
  const WRITTEN = 100 * L.itemsPerPlan;
  let written = 0, cut = false;
  const answers: { items: RawItem[]; alone: boolean; needs: string }[] = [];
  for (const table of tablesOf(lines)) {
    const id = table.head.findIndex(name => /^(?:todos?|tasks?|id|#)$/i.test(name)), needs = table.head.findIndex(name => /^(?:depends on|blocked by)\b/i.test(name));
    if (id < 0 || needs < 0) continue;
    for (const row of table.rows) {
      if (written > WRITTEN) { cut = true; break; }
      // A row may stand for several tasks: `4, 5` or `F1-F4`. Else its id is followed by a name.
      const cell = row[id] ?? '', several = OMO_NEEDS(cell), first = OMO_ROW.exec(tidy(cell))?.[1];
      written += several.written;
      const labels = several.text === null ? several.refs : first === undefined ? [] : [first];
      const of = labels.flatMap(label => byLabel.get(label.toLowerCase()) ?? byLabel.get(otherForm(label).toLowerCase()) ?? []).filter(item => !stated.has(item));
      if (of.length) answers.push({ items: of, alone: labels.length === 1, needs: row[needs] ?? '' });
    }
  }
  // A row of its own says more than a row for a whole wave, wherever the two stand; and a row that names tasks more than `Wave 1`.
  const exact = new Set<RawItem>();
  let answered = 0;
  for (const alone of [true, false]) for (const row of answers) if (row.alone === alone) {
    let found: Prerequisites | null = null;
    for (const item of row.items) {
      if (item.refs.length || !alone && exact.has(item)) continue;
      if (answered > WRITTEN) { cut = true; break; }
      if (!found) { found = OMO_NEEDS(row.needs); answered += found.written; }
      if (alone && row.needs.trim() !== '') exact.add(item);
      if (item.waitText === null || found.refs.length) { item.refs = found.refs; item.waitText = found.text; }
    }
  }
  const labels = new Set(items.map(item => item.label?.toLowerCase()));
  for (const item of items) item.refs = item.refs.map(ref => { const other = otherForm(ref); return !labels.has(ref.toLowerCase()) && labels.has(other.toLowerCase()) ? other : ref; });
  const plan = finish(items, { title: firstTitle(lines), goal: named(lines, 'What you[’\']ll get'), openspec: openspecOf(text) });
  return cut ? { ...plan, complete: false } : plan;
}

export interface OmoWork { plan: string; state: ProjectWorkState; sessions: string[]; worktree: string | null; current: boolean }
/** `boulder.json`: the works it records, the newest form and the older one alike. Paths are as written. Null when it is no such record, as when half of it is written. */
export function readOmoWorks(text: string): OmoWork[] | null {
  const file = objectOf(text);
  if (!file) return null;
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
/** `Requires`, alone or with more after a mark (`Requires (output)`, `Requires → output`). `Requires review` asks something else, and `Requires / unblocks` may name what comes after. */
const SLIM_REQUIRES = /^(?:(?:concrete|hard)\s+)?requires?(?:\s+(?:first|tasks?|units?|ids?))?\s*(?:$|[(→⇒:]|[-=]>|[/;,&+·](?!.*\b(?:(?:un)?blocks?|unlocks|enables|releases|precedes)\b))/i;
const namesNeeds = (name: string): boolean => SLIM_NEEDS.test(name) || SLIM_REQUIRES.test(name);
/** The column that names prerequisites, or -1. `Requires` may also be what a part runs on, so a plainer name beside it goes first. */
const needsColumn = (head: readonly string[]): number => { const plain = head.findIndex((name, n) => n > 0 && SLIM_NEEDS.test(name)); return plain > 0 ? plain : head.findIndex((name, n) => n > 0 && SLIM_REQUIRES.test(name)); };
const SLIM_DONE = /^(?:done|completed?|finished|passed|merged|yes|x|\[x\]|✅|✓|✔)(?![\p{L}\p{N}])/u;
/** What a finished row may add without taking anything back: the same said twice, a pull request, a commit, or all of a count. */
const SLIM_PROOF = /\b(?:pr|pull request)s? ?#?\d+\b(?! ?(?:\/|of) ?\d)|\b(?:completed?|yes|in|via|pr|commit)\b|#\d+\b|\b(?=[a-f]*\d)[0-9a-f]{7,40}\b|\b100 ?%|\b(\d{1,4}) ?(?:\/|of) ?\1\b/g;
function slimState(cell: string): ProjectItemState {
  const word = tidy(cell).toLowerCase();
  return word === '' ? 'unknown'
    : SLIM_DONE.test(word) ? saysNoMore(word.replace(SLIM_DONE, '').replace(SLIM_PROOF, '')) ? 'done' : 'unknown' : /^(?:blocked|halted|failed|stopped|\[~\])/.test(word) ? 'stopped'
    : /^(?:open|to ?do|pending|planned|not (?:started|done)|queued|ready|waiting|in[ -]progress|active|running|started|no|\[ ?\])/.test(word) ? 'open' : 'unknown';
}
const SLIM_ARROW = /→|⇒|[-=]>/;
/** In a column such as `Requires → output` each statement leads from what is needed to what comes of it, which may be another task's. Only the first is a prerequisite. */
function beforeArrow(cell: string): string {
  if (!SLIM_ARROW.test(cell)) return cell;
  const kept: string[] = [];
  let told = false;
  for (const part of cell.split(';')) {
    const at = part.search(SLIM_ARROW);
    if (at >= 0) { kept.push(part.slice(0, at).trim()); told = true; } else if (!told) kept.push(part.trim());
  }
  const named = kept.filter(part => !NOTHING.test(part));
  return (named.length ? named : kept).join('; ');
}
/**
 * Words after which a number may be an id, or a place that is looked for later, also where they begin with a capital: what a task is
 * called, words that join or relate, and what one does with a task.
 */
const BEFORE_NUMBER = new RegExp(`^(?:${[
  'to-dos?|aufgaben?|schritte?|tareas?|pasos?|t[âa]ches?|[ée]tapes?|tarefas?|etapas?|pass[oi]s?|attivit[àa]|taak|taken|stap(?:pen)?',
  'nach|erst|dann|voraussetzung(?:en)?|puis|luego|depois|poi|compit[oi]|ben[öo]tigt|braucht|erfordert|h[äa]ngt|apr[èe]s|n[ée]cessite|requiert|d[ée]pend|despu[ée]s|tras|requiere|necesita|depende|ap[óo]s|requer|precisa|dopo|richiede|dipende|na|vereist',
  'verif(?:y|ies|ied)|integrat(?:es?|ed|ing)|reviews?', '(?:sub-?)?tasks?|todos?|units?|items?|components?|lanes?|slices?|stor(?:y|ies)|rows?|ids?|nos?|nr|numbers?|steps?|parts?|modules?|areas?|milestones?|tickets?|issues?|chunks?|deliverables?|features?|work(?:streams?| ?packages?)|packages?|wps?|prs?', ...PLACES.flatMap(word => [word, plural(word)]),
  'and|or|to|through|all|any|each|both|either|everything|between|on|upon|after|before|until|once|when|while|since|if|from|of|with|without|within|for|by|via|in|into|at|against|behind|alongside|during|because|as|than|that|plus|also|then|so|but|not|except|only|just|hard|soft|ideally|mostly|is|are|was|were|be|see',
  '(?:un)?block(?:s|ed|ers?|ing)?|gat(?:es?|ed|ing)|depend(?:s|ed|ing|ent|enc(?:y|ies))?|deps?|pre-?req(?:uisite)?s?|requir(?:es?|ed|ing|ements?)|need(?:s|ed|ing)?|(?:a)?wait(?:s|ed|ing)?|pending|follow(?:s|ed|ing)?|us(?:es?|ed|ing)|extend(?:s|ed|ing)?|reus(?:es?|ed|ing)|consum(?:es?|ed|ing)',
  'start(?:s|ed|ing)?|finish(?:es|ed|ing)?|complet(?:es?|ed|ing|ion)|merg(?:es?|ed|ing)|land(?:s|ed|ing)?|ship(?:s|ped|ping)?|clos(?:es?|ed|ing)|accept(?:s|ed|ing)?|approv(?:es?|ed|ing)|deliver(?:s|ed|ing)?|implement(?:s|ed|ing)?|do|done|ready|green|parallel|results?|outputs?',
].join('|')})$`, 'i');
/** Small words whose number is their own, or that count: `version 2`, `node 22`, `the 3 exporters`. */
const OWNS_NUMBER = /^(?:the|an?|these|those|least|most|first|last|next|previous|other|another|every|v|ver|versions?|releases?|sections?|chapters?|pages?|lines?|figures?|tables?|levels?|tiers?|options?|nodejs|node|openssl|curl|git|docker|kubernetes|k8s|helm|terraform|ansible|nginx|kafka|rabbitmq|mongo(?:db)?|mariadb|elasticsearch|graphql|grpc|prisma|drizzle|jest|vitest|playwright|cypress|babel|rollup|esbuild|gradle|maven|spring|junit|pytest|numpy|pandas|cmake|clang|gcc|glibc|libc|lua|perl|scala|elixir|erlang|otp|haskell|express|fastify|flask|fastapi|next|expo|gtk|qt|bun|deno|npm|pnpm|yarn|python|java|php|ruby|rails|go|rust|swift|kotlin|dotnet|react|vue|angular|svelte|nuxt|django|laravel|typescript|tailwind|vite|webpack|eslint|zod|electron|postgres(?:ql)?|mysql|sqlite|redis|ios|android|macos|windows|ubuntu|debian|chrome|firefox|safari|http|tls|oauth|es)$/;
/** Not after the word for a task: `Task 2 review` is task 2. */
const PEOPLE = /(?<![\w.-])(?<!\b(?:tasks?|todos?|units?|items?|components?|steps?)\s(?:\d{1,6}\s?[–-]\s?)?|#)\d+ (people|persons?|teams|users|members|owners|maintainers|engineers|developers|devs|leads|testers|reviewers?|approvers?|approvals?|reviews?)\b/gi;
/** `Tasks 1 and 2 reviews`: all of them are tasks. */
const AFTER_TASKS = /\btasks (?:\d{1,6}(?:\s?[,&+/–-]\s?(?:and )?|\s(?:and|or|to|through)\s)){1,20}$/i;
/** What follows such a count, where no title is known. */
const AFTER_PEOPLE = /\s*(?:[,;.)]|$|(?:and|or|to|from|must|have|approve|agree|sign)\b)/iy;
/** `2 reviewers` is a count. `2 Review UI` and `4 Members list` are rows with their titles, so a word with a capital, or for one, counts only where nothing of a title follows. */
const withoutCounts = (text: string, titles: ReadonlyMap<string, string>): string => {
  // `6 Review and merge` begins with the name of row 6, and `2 reviewers` not with the name Review.
  const named = (all: string, id: string, from: number) => { const name = titles.get(id); return !!name && all.slice(from, from + name.length).toLowerCase() === name && !/[\p{L}\p{N}_]/u.test(all[from + name.length] ?? ''); };
  // `2 Weeks view` too, where weeks would be counted below.
  return text.replace(/(?<![\w.-])(\d+) (?=(?:tasks|todos|units|items|minutes|hours|days|weeks|months)\b)/gi, (whole, id: string, at: number) => named(text, id, at + whole.length) ? `${id}: ` : whole).replace(PEOPLE, (whole, word: string, at: number, all: string) => {
    const id = /^\d+/.exec(whole)![0];
    // `2 review` is no count, and one that ends a list of tasks is none either.
    if (named(all, id, at + whole.length - word.length) || (/^(?:review|approval)$/i.test(word) && id !== '1') || (/^(?:review|approval)s?$/i.test(word) && AFTER_TASKS.test(all.slice(Math.max(0, at - 200), at)))) return whole;
    AFTER_PEOPLE.lastIndex = at + whole.length;
    return /^(?:people|[a-z]+s)$/.test(word) || AFTER_PEOPLE.test(all) ? `_ ${word}` : whole;
  });
};
/**
 * `Python 3`, `zod@3` and `HTTP/2` name something else, whatever the numbers of the tasks are. That is a name in Latin letters with a
 * capital, or one of the small words above, and no tag such as `<br>`. What ends with the title of that row names it. In `Node 22 and 1`, where 22 is past the last row (`greatest`), 1 is a row; `Python 2 or 3` are versions. `own` has what the table calls its rows. `Step 2 of the release` is a part of something else.
 */
const withoutNumbers = (text: string, own: ReadonlySet<string>, titles: ReadonlyMap<string, string>, greatest: number): string => withoutCounts(text, titles).replace(/(?<![\p{L}\p{N}_.'’<-])(\p{Script=Latin}[\p{L}\p{N}_.'’-]*)((?: |\/| ?[@<>=~^]+ ?)v?)(\d+(?:\.\d+)*)((?: ?(?:[-–/]|\b(?:to|and|or)\b) ?\d+(?:\.\d+)*)*)/gu, (whole, word: string, between: string, number: string, more: string, at: number, all: string) => {
  const name = word.replace(/\.$/, ''), end = at + word.length, title = titles.get(number), titled = !!title && all.slice(Math.max(0, end - title.length), end).toLowerCase() === title && !/[\p{L}\p{N}_]/u.test(all[end - title.length - 1] ?? '');
  return between === ' ' && !(/^(?:step|part)s?$/i.test(name) && /^ of\b/.test(all.slice(at + whole.length, at + whole.length + 4))) && (BEFORE_NUMBER.test(name) || own.has(name.toLowerCase()) || titled || (/^\p{Ll}/u.test(name) && !OWNS_NUMBER.test(name))) ? whole : `${word}${between}_${/^ (?:and|\/) /.test(more) && !number.includes('.') && Number(number) > greatest && /^\s*(?:$|[,;.)]|(?:and|or)\b)/i.test(all.slice(at + whole.length, at + whole.length + 8)) ? more : ''}`;
});
/** Words of one or two letters that a sentence has: only in the case of the table are they an id. */
const SHORT_WORD = /^(?:[a-z]|am|an|as|at|be|by|do|go|he|if|in|is|it|me|my|no|of|ok|on|or|so|to|up|us|vs|we)$/i;
/** What a reference to a row says after its number: the first two words of its title. */
const shortName = (title: string): string => /^\S{1,80}(?: \S{1,80})?/.exec(tidy(title))?.[0].toLowerCase() ?? '';
/** Reads the prerequisites that tasks with these ids name. `titles` has the `shortName` of each. */
function slimNeeds(ids: readonly string[], own: string | null = null, called: ReadonlySet<string> = new Set(), titles: ReadonlyMap<string, string> = new Map()): (text: string) => Pick<RawItem, 'refs' | 'waitText'> {
  // The names become alternatives of one pattern, so there are only as many as the plan has items. A pattern has a greatest
  // length too: what is longer than a title is a text, which no other row names.
  const labels = [...new Set(ids.slice(0, L.itemsPerPlan))].filter(at => at.length <= T.title).sort((a, b) => b.length - a.length), written = new Set(ids), known = new Set(ids.map(at => at.toLowerCase()));
  // Ids of one form (U1, U1.2, 3, …) are one pattern, however many there are. It also finds the ids of that form
  // that the table does not have, so that a wrong one is said and not lost.
  const FORM = /^((?:[A-Za-z]+[-.]?)?)\d+(?:\.\d+)*[a-z]?$/;
  const escaped = labels.filter(at => !FORM.test(at)).map(literal);
  const starts = new Set(labels.flatMap(at => FORM.exec(at)?.[1] ?? [])), forms = [...starts].sort((a, b) => b.length - a.length).map(at => `${literal(at)}\\d+(?:\\.\\d+)*[a-z]?`);
  const named = labels.filter(at => !FORM.test(at) && /\p{L}.*\d/su.test(at)).map(literal), numbered = new RegExp(`((?<![\\p{L}\\p{N}_])(?:${named.join('|') || '(?!)'})(?![\\p{L}\\p{N}_]))`, 'giu');
  const needed = prerequisitesBy(new RegExp([...escaped, ...forms].join('|') || '(?!)', 'i'), own);
  const greatest = ids.reduce((most, id) => /^\d+$/.test(id) ? Math.max(most, Number(id)) : most, 0);
  return text => {
    const { refs: all, text: waitText } = needed(text);
    if (waitText === null) return { refs: all, waitText };
    // `None for the draft; U2 for acceptance`: nothing is needed before it, and what the ids are for is in the wording.
    if (/^(?:none|nothing)\b/i.test(waitText)) return { refs: [], waitText };
    // A name of this plan that has a number of its own, such as `Schema 1`, stays whole.
    const refs = starts.has('') ? needed(tidy(text).split(numbered).map((part, n) => n % 2 ? part : withoutNumbers(part, called, titles, greatest)).join('')).refs : all;
    // In a sentence, a bare number that is no id of the table is only a number, `a` and `or` are not the tasks A and OR, and `v3` is not an id beside V4.
    return { refs: refs.filter(ref => SHORT_WORD.test(ref) ? written.has(ref) : known.has(ref.toLowerCase()) || (!/^\d/.test(ref) && starts.has(FORM.exec(ref)?.[1] ?? ''))), waitText };
  };
}

/** What a table without prerequisites must have beside its ids and its status to be one of tasks. */
const SLIM_OUTCOME = /^(?:(?:[\w-]+ ){0,3}outcomes?|(?:independently [\w-]+ )?results?|titles?|tasks?|deliverables?|work(?: items?)?)$/i;
/** Columns and headings of other tables that also have an id and a status. */
const SLIM_OTHER_TABLE = /\b(?:risks?|decisions?|options?|alternatives?|questions?|assumptions?|findings?|issues?|defects?|bugs?|severity|likelihood|impact|mitigations?|rationale|files?|paths?|history|changelog)\b/i;
/** The column after the first says what the rows are: in these tables they are checks or demands, whatever their result is called. */
const SLIM_CHECKED = /^(?:checks?|tests?|test cases?|scenarios?|commands?|gaps?|metrics?|versions?|requirements?|(?:acceptance )?criteri(?:on|a))$/i;
/** Sections whose tables list proof, demands or references, unless they also say that they list work. */
const SLIM_OTHER_SECTION = /\b(?:evidence|proof|checks?|checklist|verification|validation|tests?|testing|qa|acceptance|criteria|requirements?|references?|blockers?|gaps?|adrs?|health)\b/i, SLIM_WORK_SECTION = /\b(?:tasks?|work|units?|components?|implementation|plan|lanes?)\b/i;
const isStatus = (name: string): boolean => /^(?:status|state|done)$/i.test(name);
/** Every table that lists tasks with a status, but names no prerequisites. Of several, those with the columns of the first; `listed` are all that list tasks. */
function statusTables(all: readonly Table[]): { tables: Table[]; listed: Table[] } {
  const told = (table: Table) => table.head.some((name, n) => n > 0 && SLIM_OUTCOME.test(name)), columns = (table: Table) => table.head.join('\n').toLowerCase();
  const listed = all.filter(table => {
    const { head, rows, group } = table, [first = ''] = head, status = head.findIndex(isStatus);
    if (!rows.length || !/^(?:ids?|units?|components?|tasks?|work units?)\b/i.test(first) || status < 1 || head.filter(isStatus).length > 1 || [...head, group ?? ''].some(name => SLIM_OTHER_TABLE.test(name))) return false;
    if (SLIM_CHECKED.test(head[1]!) || (group !== null && SLIM_OTHER_SECTION.test(group) && !SLIM_WORK_SECTION.test(group))) return false;
    return told(table) || /^(?:tasks?|units?|work units?)$/i.test(first);
  });
  // A list of tasks may do without an outcome: then every row must say in known words how far it is.
  const found = listed.filter(table => told(table) || table.rows.every(row => slimState(row[table.head.findIndex(isStatus)] ?? '') !== 'unknown')), tables = found.filter(table => columns(table) === columns(found[0]!));
  return { tables, listed };
}

/** `**1. Title**`, `**Task 1: Title**` or `**1.** Title`: a box whose bold text begins with a number of its own. */
const SLIM_BOX = /^\*\*(?:task\s+(\d{1,6}(?:\.\d{1,6}){0,8}[a-z]?)\b|(\d{1,6}(?:\.\d{1,6}){0,8}[a-z]?)(?=[.:)]|\s[–—-]\s))(.*)$/i;
/** A field of a task: any name in bold, and the names of prerequisites without it. */
const SLIM_TASK_FIELD = /^(?:[-*+]\s+)?(?:\*\*([^*:]{1,80})(?::\*\*|\*\*\s*:)|(dependencies|depends on|prerequisites|requires|blocked by)\s*:)\s*(.*)$/i;
/**
 * Tasks that are boxes with a number, under headings of any name. Deeper boxes are their steps and deeper fields their details. `open`:
 * a box beside them that is neither is not ticked.
 */
function readSlimBoxes(lines: readonly Line[]): { items: RawItem[]; open: boolean } {
  interface Field { name: string; text: string; needs: boolean; indent: number }
  const found: { item: RawItem; indent: number; fields: Field[] }[] = [];
  let task: (typeof found)[number] | null = null, field: Field | null = null, group: string | null = null, open = false, gap = false, title = false;
  for (const line of lines) {
    if (line.level) { group = line.level > 1 ? line.heading : null; task = null; continue; }
    if (line.text.trim() === '') { gap = true; title = false; continue; }
    const box = checkbox(line.text), indent = /^[ \t]*/.exec(line.text)![0].replaceAll('\t', '    ').length, apart = gap, list = /^\s*(?:[-*+]|\d{1,9}[.)])\s/.test(line.text);
    gap = false;
    if (box && task && box.indent > task.indent) { task.item.steps.push(step(box)); field = null; title = false; continue; }
    if (box) {
      const at = SLIM_BOX.exec(box.text), name = at?.[3]!.replace(/^(?:\*\*|[\s.:)–—-])+/, '');
      field = null; task = null; title = false;
      if (!at || !name) { open ||= box.mark !== 'done'; continue; }
      const item = raw(at[1] ?? at[2]!, name, box.mark, 'checkbox');
      item.group = group;
      found.push(task = { item, indent: box.indent, fields: [] });
      // Its name ends with the bold text, which may go on over the next lines.
      title = box.text.split('**').length % 2 === 0;
      continue;
    }
    // A box in a numbered list is no task here, but it may be one.
    if (ANY_BOX.test(line.text) && !(task && indent > task.indent)) open ||= /\[[ ~]\]/.test(line.text.slice(0, line.text.indexOf(']') + 1));
    if (!task) continue;
    if (title && !list && task.item.title.length < T.title) { task.item.title += ` ${line.text.trim()}`; title = !line.text.includes('**'); continue; }
    title = false;
    if (indent <= task.indent && (apart || list)) { task = null; field = null; continue; }
    const body = line.text.trim(), named = SLIM_TASK_FIELD.exec(body);
    if (named && !(field && indent > field.indent)) {
      const name = (named[1] ?? named[2]!).trim();
      task.fields.push(field = { name, text: named[3]!, needs: namesNeeds(name), indent });
    // A field goes on with deeper lines, with a list right below its name, and where its line cannot end.
    } else if (field && (indent > field.indent || field.text === '' || (!list && !apart && /(?:[,&+]|\band)$/.test(field.text)))) { if (field.text.length < SLIM_LINE) field.text += `${field.text !== '' && list ? ';' : ''} ${body.replace(/^[-*+]\s+/, '')}`; }
    else field = null;
  }
  const needed = slimNeeds(found.map(at => at.item.label!), null, undefined, new Map(found.map(at => [at.item.label!, shortName(at.item.title)])));
  for (const { item, fields } of found) {
    const needs = fields.find(at => at.needs);
    if (needs) Object.assign(item, needed(needs.text));
    item.details = fields.filter(at => at !== needs && tidy(at.text) !== '').map(at => ({ name: clean(at.name, T.detailName), text: clean(at.text, T.detail) }));
  }
  return { items: found.map(at => at.item), open };
}

const statusNamed = (words: string): string => String.raw`(?:(?:current|overall|project|plan|implementation|delivery)\s+)?(?:${words})`, STATUS_WORDS = 'status|статус|状态|狀態', STATUS_NAME = statusNamed(`${STATUS_WORDS}|state|состояние`);
/** What may stand before the words of a value: `**In progress**`, `_draft_`, `🟢 Active`. */
const MARKS = String.raw`\s*_~\x60\p{Extended_Pictographic}\ufe0f`;
/** What a line must be for a file to say of itself how far it is: `**Status:** draft`, `status: draft` or the row of a table. */
const STATES_STATUS = new RegExp(String.raw`^\s*(?:>\s*)?(?:[-*+]\s+)?(?:[*_]{0,3}${STATUS_NAME}[*_]{0,3}\s*[:：]([${MARKS}]*[^${MARKS}]?)|\|\s*[*_]{0,3}${STATUS_NAME}[*_]{0,3}\s*\|\s*([^\s|][^|]*)(\|\s*[^\s|])?)`, 'iu');
/** What a plan says of itself in such a row. `| Status | Meaning |` is the head of a table about them. */
const STATED = /^(?:draft|proposed|proposal|agreed|approved|accepted|rejected|final|paused|on hold|deferred|postponed|superseded|obsolete|abandoned|cancell?ed|withdrawn|(?:in|under) (?:review|discussion)|черновик|в работе|готово|завершено|草稿|进行中|已完成|完成)(?![\p{L}\p{N}])/iu;
const STATUS_SECTION = new RegExp(String.raw`^(?:\d+(?:\.\d+)*[.):]? +)?${statusNamed(STATUS_WORDS)}(?: ?[:：–—(-].*)?$`, 'i');
/** A box in any list, a numbered one too, also where this reader takes it for nothing else. */
const ANY_BOX = /^\s*(?:>\s*)?(?:[-*+]|\d{1,9}[.)])\s+\[[ xX~-]\](?:\s|$)/;
const STAGE = /^(?:phase|stage|wave|milestone|step|task)\s+(?:\d|[A-Z]\b)/i;
/**
 * Whether a text that no task was found in is no more than one: it has no checkbox, no section about its status and not several stages or tasks.
 * It states no status either, in a line of its own or for the rows of a table whose tasks could not be told. In its first lines every
 * form of a status counts; below, where `Status: 404` and `| Status | Meaning |` may be what it is about, only a line that says it in words
 * and a row of two cells whose second is a state.
 */
export function isPlainText(text: string): boolean {
  const lines = linesOf(text);
  let begun = false, stages = 0;
  for (const line of lines) {
    if (line.level) {
      if (STATUS_SECTION.test(line.heading) || (STAGE.test(line.heading) && ++stages > 1)) return false;
      begun ||= line.level > 1;
      continue;
    }
    const states = STATES_STATUS.exec(line.text);
    if (ANY_BOX.test(line.text)) return false;
    if (!states) continue;
    const cell = tidy(states[2] ?? ''), word = cell.replace(/^[\s\p{Extended_Pictographic}\ufe0f]+/u, '');
    if ((begun ? /[\p{L}\p{Extended_Pictographic}]/u : /[^\s*_~\x60]/).test(states[1] ?? '') || (!begun && cell !== '') || (cell !== '' && states[3] === undefined && (STATED.test(word) || slimState(cell) !== 'unknown' || slimState(word) !== 'unknown'))) return false;
  }
  return !tablesOf(lines).some(({ head, rows, group }) => rows.length > 0 && (SLIM_FIRST.test(head[0] ?? '') || /^(?:phases?|stages?|waves?|milestones?|steps?)\b/i.test(head[0] ?? '')) && head.some((name, n) => n > 0 && isStatus(name)) && ![...head, group ?? ''].some(name => SLIM_OTHER_TABLE.test(name)));
}

export function readSlimPlan(text: string): PlanContent {
  const lines = linesOf(text), about = { title: firstTitle(lines), goal: named(lines, 'Goal'), openspec: openspecOf(text) }, all = tablesOf(lines);
  const naming = all.filter(at => SLIM_FIRST.test(at.head[0] ?? '') && needsColumn(at.head) > 0), plain = naming.find(at => at.head.some((name, n) => n > 0 && SLIM_NEEDS.test(name)));
  const boxes = readSlimBoxes(lines), { tables, listed } = statusTables(all), names = (at: Table) => /^(?:tasks?|units?|work units?)$/i.test(at.head[0]!) || at.head.some((name, n) => n > 0 && (/^(?:title|name|goal|task)\b/i.test(name) || SLIM_OUTCOME.test(name))), says = (at: Table) => names(at) || at.head.some((name, n) => n > 0 && isStatus(name));
  // `Requires` may be what a part runs on. Such a table is one of tasks when it names a row, or when nothing else is and it says what the rows are or how far.
  const required = plain ?? naming.find(at => slimRows(at).some(row => row.refs.length)) ?? (boxes.items.length || tables.length ? undefined : naming.find(says));
  const read = required ? [required] : boxes.items.length ? [] : tables, tasks = read.length ? read.flatMap(slimRows) : boxes.items, plan = finish(tasks, about);
  // A box or a table of tasks beside the tasks may be more of them: what it stands for is not known, so not all was read. One that
  // says more of the known tasks, such as what they require, is none. Two lists may both number theirs, so a number alone is no name,
  // and with ids such as U1 and U2 two tasks are not the same for their title.
  const idOf = (at: RawItem) => /\p{L}/u.test(at.label ?? '') ? tidy(at.label!).toLowerCase() : null, titleOf = (at: RawItem) => tidy(at.title).toLowerCase().replace(/^(?:tasks?|units?) \d+(?:\.\d+)*(?: ?[:.]| [–—-]) /, '');
  const ids = new Set(tasks.map(idOf)), titles = new Set(tasks.map(titleOf)), unnamed = new Set(tasks.filter(at => idOf(at) === null).map(titleOf));
  // A row that says only the number of a task is that one.
  const numbers = new Set(tasks.map(at => (at.label ?? '').toLowerCase())), only = (name: string) => name.replace(/^(?:(?:tasks?|units?) ?)?#?(?=\d)/, '');
  const fresh = (row: RawItem) => { const id = idOf(row), title = titleOf(row); if (numbers.has(only(title))) return false; return id === null ? !titles.has(title) && !ids.has(title) : !ids.has(id) && !unnamed.has(title) && !titles.has(id); };
  const others = all.filter(at => !read.includes(at) && (listed.includes(at) || (naming.includes(at) && names(at)))), left = (row: RawItem) => fresh(row) && row.state !== 'done';
  // What is finished too leaves nothing open. And a table that names prerequisites is the list of tasks: what stands beside it matters once all of those are done.
  const unread = plan.counts.total > 0 && (!plain || plan.counts.done === plan.counts.total) && (boxes.open || (read.length > 0 && boxes.items.some(left)) || others.some(at => slimRows(at).some(left)));
  return unread ? { ...plan, complete: false, unread } : plan;
}
/** The tasks of one table. */
function slimRows(table: Table): RawItem[] {
  const needs = needsColumn(table.head), status = table.head.findIndex((name, n) => n > 0 && /^(?:status|state|done)$/i.test(name));
  const column = (pattern: RegExp) => table.head.findIndex((name, n) => n > 0 && n !== needs && n !== status && pattern.test(name)), known = column(/^(?:outcome|title|name|description|goal|unit|component|task|deliverable)\b/i);
  const titled = known < 0 ? column(SLIM_OUTCOME) : known, arrow = needs > 0 && SLIM_ARROW.test(table.head[needs]!);
  // A table without another name column may number its phases: then `Phase 1` is its row 1.
  // A result is filled in as the work goes on: beside it, a phase is still what the rows are.
  // So it is where its column has a name of its own for each row, such as Foundation, and no numbers of groups.
  const own = known < 0 ? PLACES.find(word => {
    const at = table.head.findIndex(name => new RegExp(`^${word}s?$`, 'i').test(name)), cells = table.rows.map(row => tidy(row[at] ?? '').toLowerCase());
    return at >= 0 && (titled < 0 || /^results?$/i.test(table.head[titled]!) || (new Set(cells).size === cells.length && cells.every(cell => /\p{L}/u.test(cell) && !/\d/.test(cell))));
  }) ?? null : null;
  const firsts = table.rows.flatMap(row => { const first = tidy((row[0] ?? '').replaceAll('`', '')); return first === '' ? [] : [{ row, first }]; });
  // `K · types`, `A / tables` and `U-sound · 2.1` begin with a short id in capitals, where each row has another one.
  const codes = new Map<string, number>(), codeOf = (first: string) => /^([A-Z]{1,2}(?:\+|-[A-Za-z0-9]{1,12})?) [·/:–—-]{1,2} (?=\S)/.exec(first)?.[1];
  for (const { first } of firsts) { const code = codeOf(first); if (code) codes.set(code, (codes.get(code) ?? 0) + 1); }
  const rows = firsts.map(({ row, first }) => {
    const split = /^([A-Za-z]{0,8}[-.]?\d+(?:[.-]\d+)*[a-z]?|[A-Za-z][A-Za-z0-9_-]*)(?:\s*[:.—–-]\s+|\s+|$)(.*)$/.exec(first), code = codeOf(first);
    // The first column may be a name of several words: then the whole of it is the id.
    const numbered = split && (/\d/.test(split[1]!) || split[2] === ''), label = code !== undefined && codes.get(code) === 1 ? code : numbered ? split[1]! : first;
    return { row, label, rest: label === first ? '' : first.slice(label.length).replace(/^(?:\s*[·/:.–—-]{1,2}(?=\s))?\s+/, '') };
  });
  // In a table with a column `Slice (what)`, `Slice 2` is a row. A column after the names, such as `Python version`, tells something else of them.
  const called = new Set(table.head.flatMap((name, n) => n !== needs && n !== status && n <= Math.max(titled, 1) ? (name.toLowerCase().replace(/\([^)]*\)/g, '').match(/\p{L}+(?:-\p{L}+)*/gu) ?? []).slice(-1).flatMap(word => [word, plural(word)]) : []));
  const titles = new Map(rows.map(({ row, label, rest }) => [label, shortName(rest || tidy(titled < 0 ? '' : row[titled] ?? ''))]));
  const needed = slimNeeds(rows.map(at => at.label), own, called, titles), bare = rows.every(({ label, rest }) => rest === '' && /^(?:\S*\d\S*|[A-Z])$/.test(label));
  return rows.map(({ row, label, rest }, at) => {
    const state = status < 0 ? 'unknown' : slimState(row[status] ?? ''), cell = titled < 0 ? '' : row[titled] ?? '';
    // An outcome names a row. Its work does only where no row has another name, and a result only where the table names no prerequisites.
    const names = cell !== '' && (titled === known || (needs < 0 && /outcome/i.test(table.head[titled]!)) || (bare && (needs < 0 || !/^results?$/i.test(table.head[titled]!)) && /\p{L}/u.test(cell) && !/^(?:tb[dc]|n\/?a|none|pending)$/i.test(tidy(cell)))), name = names && !/\p{L}/u.test(rest) ? cell : rest || label;
    const item = raw(label, name, state, state === 'unknown' ? 'none' : 'status');
    // A row past the limit is only counted.
    if (at >= L.itemsPerPlan) return item;
    const wanted = needs < 0 ? '' : row[needs] ?? '';
    if (wanted !== '') Object.assign(item, needed(arrow ? beforeArrow(wanted) : wanted));
    item.group = table.group;
    // `A · 1.1`: the numbers after the id are no name.
    if (rest !== '' && name !== rest) item.details.push({ name: clean(table.head[0]!, T.detailName), text: clean(row[0]!, T.detail) });
    // The cells a row has, not the columns of its table; one detail more than the limit shows that some are left out.
    for (let n = 1; n < Math.min(row.length, table.head.length) && item.details.length <= L.detailsPerItem; n++) {
      if ((n !== needs || (arrow && SLIM_ARROW.test(row[n]!))) && !(n === titled && name === cell) && tidy(row[n]!) !== '') item.details.push({ name: clean(table.head[n]!, T.detailName), text: clean(row[n]!, T.detail) });
    }
    return item;
  });
}
/** Whatever a line says after `completed` than when, and that all of it was accepted, may be what is not finished. */
const saysNoMore = (rest: string): boolean => rest.length <= 200 && /^[^\p{L}\p{N}]*$/u.test(rest.replace(/\d{4}-\d{2}-\d{2}(?:[T ][\d:.]+)?(?:Z| ?UTC| ?GMT|[+-]\d{2}:?\d{2})?/gi, '').replace(/\b(?:all(?: (?:lanes|passes|gates|tests|work))?|and|on|at|is|are|was|were|has|have|been|done|finished|accepted|approved|committed|merged|passed|shipped|verified)\b/gi, ''));
/** `.slim/deepwork/<session>.md`: which work a session is on, and whether it is finished. */
export function readSlimRouter(text: string): { slug: string; state: ProjectWorkState } | null {
  const slug = /^[ \t]*(?:[-*][ \t]+)?`?slug`?:[ \t]*`?([^\s`]+)`?[ \t]*$/m.exec(text)?.[1], status = /^[ \t]*(?:[-*][ \t]+)?`?status`?:[ \t]*`?([a-z_-]+)([^\r\n]*)/mi.exec(text), state = status?.[1]!.toLowerCase();
  return slug ? { slug, state: state === 'active' ? 'active' : state === 'completed' && saysNoMore(status![2]!) ? 'completed' : 'other' } : null;
}

// A Deepwork progress file is a page of prose without a template, written over as the work goes on. What it says of its pass and
// its next step is passed on in its own words. A lane is only a name in it: no box and no word there says whether it was accepted.

/** Longer than any text that is passed on, so that a shortened one still ends in the mark. */
const SLIM_LINE = 4096;
/** The most lanes that are kept of one file, and the most fields: past it they are left out, and the reading is not complete. */
const SLIM_KEPT = 4 * L.itemsPerPlan;
/** A line as it is compared: without its list mark, checkbox, a sign such as ✅ before it, bold and slanted marks and backticks. */
function slimWords(text: string): string {
  const words = tidy(text);
  // Most lines begin with a letter and have none of them.
  return /^[a-z]/i.test(words) && !words.includes('`') ? words : words.replace(/^(?:[-*+>]|\d{1,3}[.)])(?: |$)/, '').replace(/^\[[ xX~]\] /, '').replace(/^(?:[\p{So}\ufe0f] ?)+/u, '').replaceAll('`', '').replace(/^([*_]{1,3})(?! )([^*_]+)\1/, '$2').trim();
}
const SLIM_FIELD = /^(status|current pass|pass|(?:pass (?:\d{1,3} )?)?goal|next(?: steps?| actions?| up)?|(?:pass \d{1,3} )?(?:(?:running|active|current|open) )?lanes)( ?\([^()]{0,80}\))?(?:$| ?: ?(.*)$| [-–—]{1,2} (.*)$)/i;
/** What only speaks of the work: the labels that the tool itself names, and the others under which a pass or a lane is no more than mentioned. */
const SLIM_NOTES = /^(?:(?:known|open) )?(?:constraints?|decisions?|references?|issues?|blockers?)(?:(?:, ?| ?[/&] ?| and )(?:(?:known|open) )?(?:constraints?|decisions?|references?|issues?|blockers?))*(?: ?\([^()]{0,80}\))?(?:$| ?: ?(.*)$| [-–—]{1,2} (.*)$)/i;
const SLIM_OTHER_NOTES = /^(?:pass \d{1,3} )?(?:[\p{L}'’-]{1,30} ){0,2}(?:constraints?|decisions?|references?|issues?|blockers?|risks?|questions?|notes?|history|log|(?:previous|last|earlier|finished|completed|next|later) (?:pass(?:es)?|lanes))(?:(?:,|[ /&]{1,3}) ?[\p{L}'’-]{1,30}){0,3}(?: ?\([^()]{0,80}\))?(?:$| ?: ?(.*)$| [-–—]{1,2} (.*)$)/iu;
const SLIM_PASS = /^pass (\d{1,3})(?![\w.]*\w| goal\b| (?:(?:running|active|current|open) )?lanes\b)/i;
const SLIM_LANE = /^lane (?:[a-z]|[a-z]?\d{1,3}[a-z]?)(?: ?\([^()]{0,200}\))?(?: ?: ?| [-–—]{1,2} )\S/i;
/** A heading may be the name alone. */
const SLIM_LANE_HEAD = /^lane (?:[a-z]|[a-z]?\d{1,3}[a-z]?)(?: ?\([^()]{0,200}\))?(?:$| ?:| [-–—]{1,2} )/i;
const SLIM_LANE_ID = /^lane ([a-z]?\d{0,3}[a-z]?)\b/i;
/** What says that there are none, or speaks of all of them at once, names no lane. */
const SLIM_NO_LANES = /^[(_*]*(?:(?:none|n\/a|(?:no|all)(?: [\p{L}\d]+){0,2} lanes?)(?![\p{L}\p{N}-])|nothing(?=$|[).,;:(_*]| [-–—]| (?:is )?(?:right|running|active|open|now|yet|left|at|in flight)\b)|[-–—]+$)/iu;
/** So does what only counts them, says what they wait for, or that they are not known yet. */
const SLIM_NO_NAME = /^(?:(?:\d*|both|two|three|four|five|six)(?: ?(?:\/|of) ?\d+)?(?: lanes?)?|tb[ad]|to be (?:decided|defined|planned)|(?:waiting|blocked|pending|paused|queued) (?:for|by|on|until|till|at|after|behind)\b.*)$/i;
/** A name that needs the next part of its line beside it: `@fixer`, `A`, `2`, `Lane A (@fixer)`. */
const SLIM_BARE = /^(?:lane )?#?(?:[a-z]|[a-z]?\d{1,3}[a-z]?)?(?: ?\(?@[\w.-]+\)?)?$/i;

const SLIM_STATES = new Set(('running active done complete completed finished accepted approved rejected pending queued blocked waiting failed failing passed passing merged ready dispatched launched started ' +
  'stopped paused cancelled canceled aborted reconciled reviewed verified landed shipped idle todo wip open closed').split(' '));
const SLIM_STATE_PAIRS = new Set(['in progress', 'in review', 'under review', 'in flight', 'on hold', 'to do']);
const SLIM_JOINTS = new Set(['and', 'or', 'but', 'then', '&', '/', '+']);
const SLIM_LINKS = new Set('is are was has been being now still currently not yet all'.split(' '));
/** Words about the state alone, such as `Running` or `Done (2)`: above a list they say how far its lanes are. */
function slimGroup(text: string): boolean {
  const words = text.replace(/\([^()]{0,80}\)/g, ' ').toLowerCase().split(/[^\p{L}]+/u, 9).filter(word => word !== '');
  const states = words.map((word, n) => SLIM_STATES.has(word) || SLIM_STATE_PAIRS.has(`${word} ${words[n + 1]}`) || SLIM_STATE_PAIRS.has(`${words[n - 1]} ${word}`));
  return words.length < 8 && states.includes(true) && words.every((word, n) => states[n] || word === 'and' || word === 'or' || SLIM_LINKS.has(word));
}
/** The passes a status names: one that it says is over, or not reached, is not the current one, and two joined by a word or a mark are both named. */
const SLIM_STATUS_PASS = /(\b(?:after|before|until|done with|completed|finished|accepted|approved|merged) )?\bpass(?:es)? (\d{1,3})(?![\d.]*\w)(?: ?(?:and|&|to|or|→|->) ?(\d{1,3})\b|[-–](\d{1,3})\b)?(?: ?\([^()]{0,80}\)(?= ?[:,–—-]? ?\w))?( ?(?:[✅✓✔☑]|[:,(–—-]? ?(?:(?:is|was|are|were|has|have|been|now|already|all|fully) ){0,4}(?:done|completed?|finished|accepted|approved|committed|merged|shipped)\b))?/gi;
const SLIM_STATE_ENDS = new Set([...SLIM_STATES, ...[...SLIM_STATE_PAIRS].map(pair => pair.split(' ')[1]!)]), SLIM_STATE_STARTS = new Set([...SLIM_STATES, ...SLIM_LINKS, ...[...SLIM_STATE_PAIRS].map(pair => pair.split(' ')[0]!)]);
/** The part of a name before it says how far the work is: that changes from one writing to the next, and the name must not. */
function beforeState(text: string, inside: boolean): string {
  let kept = '';
  // `blocked/in review` is two states, `Import/export` one word.
  const apart = text.includes('/') ? text.replace(/(\p{L}+)\/(?=(\p{L}+))/gu, (all, before: string, after: string) => SLIM_STATE_ENDS.has(before.toLowerCase()) && SLIM_STATE_STARTS.has(after.toLowerCase()) ? `${before} / ` : all) : text;
  for (const [n, piece] of apart.split(/([,;] )/).entries()) {
    if (n % 2) continue;
    const words = piece.split(' '), plain = words.map(word => word.toLowerCase().replace(/[^\p{L}]/gu, ''));
    const stateAt = (at: number): boolean => SLIM_STATES.has(plain[at] ?? '') || SLIM_STATE_PAIRS.has(`${plain[at]} ${plain[at + 1]}`);
    let first = 0, end = words.length;
    while (first < end && SLIM_LINKS.has(plain[first]!)) first++;
    if ((n > 0 || inside) && (/^\d/.test(piece) || stateAt(first))) break;
    // `running now` is the same state as `running`; without a state before it, such a word belongs to the name.
    let last = end;
    while (last > 0 && SLIM_LINKS.has(plain[last - 1]!)) last--;
    // `done and accepted` is one state too.
    for (let joined = true; joined;) {
      const length = SLIM_STATE_PAIRS.has(`${plain[last - 2]} ${plain[last - 1]}`) ? 2 : SLIM_STATES.has(plain[last - 1] ?? '') ? 1 : 0;
      joined = false;
      if (length === 0) break;
      for (end = last -= length; last > 0; last--) {
        const joint = SLIM_JOINTS.has(words[last - 1]!.toLowerCase());
        if (!joint && !SLIM_LINKS.has(plain[last - 1]!)) break;
        joined ||= joint;
      }
      end = last;
    }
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
const namesLane = (line: string): boolean => !SLIM_NO_NAME.test(slimName(line));

/** One statement of the file: its own line, and that with the deeper lines below it. */
interface Said { line: string; text: string; /** Of the current pass: its number, where that stands beside the label. */ number?: number | null; /** The place of the last line that it took, where the next one may go on with it. */ last?: number }
const saying = (line: string): Said => ({ line, text: line });
/** A line that goes on follows as it is; a point of its own is set apart. */
const more = (said: Said, words: string, point: boolean): void => { if (said.text.length < SLIM_LINE) said.text += `${point || /^[\p{L}\p{N} ]{1,40}: /u.test(words) ? '; ' : ' '}${words}`; };

/** A line that cannot be read alone, or that was broken where it was full: a word that joins or leads on stands at the break, or the line is long. */
const SLIM_JOIN = String.raw`(?:a|an|the|and|or|but|nor|so|then|with|without|to|for|from|of|in|on|at|by|as|into|onto|over|under|via|per|before|after|until|unless|while|when|where|which|that|whether|because|if|than|using|once)`;
const SLIM_LEADS_ON = new RegExp(String.raw`(?:[,&+/–—-]|\([^()]*|\b${SLIM_JOIN})$`, 'i'), SLIM_GOES_ON = new RegExp(String.raw`^(?:[([]|${SLIM_JOIN}\b)`);
/** The width from which a line is taken for a full one. */
const SLIM_WIDTH = 50;
/**
 * Whether a line that is not indented goes on with the sentence above it. Only where nothing else is likely: that line ends no
 * sentence, and this one begins in small letters or with a bracket and is no statement of its own, such as `owner: me` or `lane A is done`.
 */
function slimWraps(above: string, line: string): boolean {
  const text = line.trim(), before = above.trim();
  return !/[.:!?…。！？][)\]"'’”*_`]*$/.test(before) && /^[\p{Ll}([]/u.test(text) && !/^\[[ xX~]\]/.test(text) && !/^(?:lane|pass)\b/.test(text)
    && !/^[\p{L}\p{N} _'’/-]{1,40}:(?: |$)/u.test(text) && !/^(?:[\p{L}\p{N}'’]+ ){1,2}[-–—]{1,2} /u.test(text)
    && (before.length >= SLIM_WIDTH || SLIM_LEADS_ON.test(before) || SLIM_GOES_ON.test(text));
}

type SlimKind = 'status' | 'current' | 'goal' | 'pass goal' | 'next';
interface SlimLabel { kind: SlimKind | 'lanes' | 'notes'; name: string; value: string; /** The pass that the label itself names. */ of: number | null; /** A condition in brackets: the value is not said without it. */ mute: boolean; /** Not one of the tool's own words for notes. */ other: boolean; /** `Current pass (2 of 3)`: its number. */ number?: number | null }
/** The label a line begins with. `title`: a heading, which needs no colon. */
function slimLabel(line: string, title: boolean): SlimLabel | null {
  // `current_pass: 2`, as in a block of settings.
  const words = line.includes('_') ? line.replace(/^[a-z]+(?:_[a-z]+)+(?= ?:)/i, name => name.replaceAll('_', ' ')) : line;
  const marked = title || /[:–—-]/.test(words), found = marked ? SLIM_FIELD.exec(words) : null;
  if (found) {
    const name = found[1]!, label = name.toLowerCase(), brackets = found[2] ?? '', written = found[3] ?? found[4], of = /\d+/.exec(label)?.[0] ?? /\bpass (\d{1,3})\b/i.exec(brackets)?.[1];
    if ((written === undefined && !title) || (label === 'pass' && !(found[3] && /^[\p{L}\p{N}]/u.test(found[3])))) return null;
    const kind = label.endsWith('lanes') ? 'lanes' : label === 'goal' && of === undefined ? 'goal' : label.endsWith('goal') ? 'pass goal' : label.startsWith('next') ? 'next' : label.endsWith('pass') ? 'current' : 'status';
    const number = kind === 'current' ? /^ ?\((?:pass #?(\d{1,3})(?![\w.-]*\w)|#?(\d{1,3})(?: ?(?:of|\/) ?\d{1,3})?\))/i.exec(brackets) : null;
    return { kind, name, number: number && Number(number[1] ?? number[2]), value: written || (kind === 'current' && /\d/.test(brackets) ? brackets.replace(/^ ?\(|\)$/g, '') : ''), of: of === undefined || kind === 'current' ? null : Number(of), mute: brackets !== '' && of === undefined && kind !== 'lanes' && kind !== 'current', other: false };
  }
  const own = SLIM_NOTES.exec(words), notes = own ?? (marked ? SLIM_OTHER_NOTES.exec(words) : null), value = notes?.[1] ?? notes?.[2];
  return notes && (own || title || value !== undefined) ? { kind: 'notes', name: '', value: value ?? '', of: null, mute: false, other: !own } : null;
}

/** What stands below a lane, or below a point that is not understood, is not said of the plan; neither is it below notes. */
const SLIM_ELSEWHERE = -2;
/** Below the label of the current pass, whichever that is. */
const SLIM_CURRENT = -1;
/**
 * A heading, a label or a point that later lines may stand below. Deeper lines always do, and all lines up to the next heading of
 * its level stand below a heading. A label on a line of its own also holds what follows at its own indentation, while `flush`.
 */
interface Holder {
  kind: SlimLabel['kind'] | 'pass' | 'lane' | 'line' | 'other'; level: number; indent: number; list: boolean; flush: boolean;
  /** The pass that a field below it speaks of. */
  under: number | null;
  /** The blank lines before the last line that it took. */
  blanks: number;
  /** What a deeper line goes on with. */
  said: Said | null;
  /** A label whose value has not come yet. */
  put: ((words: string) => Said | null) | null;
  /** The words so far of notes or lanes: none, on the line of the label, lines of text, a list, or text after that list. */
  body: 'none' | 'told' | 'text' | 'list' | 'after';
  /** Lanes: the label, those read before it, and whether some were left out then. */
  name: string; from: number; cut: boolean;
  /** Of a list, whether it is numbered and where its points begin; of lines, whether they read as a sentence. */
  numbered: boolean; first: number; sentence: boolean; plain: boolean;
  /** One line of lanes: how many it has, and whether it ends with a semicolon. */
  kept: number; open: boolean;
  /** Lines of lanes: whether one of them names a lane by a letter, in bold or with its agent. */
  named: boolean;
  /** Its lanes stand below words about their state. */
  grouped: boolean;
}
/** What the lines say, each with the pass it is said of. */
function slimFacts(lines: readonly Line[]) {
  /** `mentioned`: passes that are spoken of only, or that a point says to be the current one which is not understood. */
  const passes = new Map<number, Said>(), mentioned = new Set<number>();
  /**
   * A pass or a lane on a line of its own: a field at the same indentation after it may be its own or the plan's. `own`: all fields
   * after it are its own, or those that are points of the list directly below it.
   */
  type Near = { under: number; own?: 'all' | 'points' | undefined; /** The blank lines before it. */ gap?: number; listed?: boolean; /** Whether lanes were left out before it. */ cut?: boolean } | null;
  /** Only the first of each kind, owner and place is kept, however often it is told; and for each kind and owner, where they stand. */
  const fields = new Map<string, { kind: SlimKind; under: number | null; near: Near; said: Said }>(), places = new Map<string, { /** The first pass or lane one stands after. */ first: Near; /** The first of all stands after none. */ led: boolean; several: boolean; apart: boolean }>();
  /** `form`: below a label, on a line of its own, or all of them on one line. `said` is null where the file says that there are none. `more`: how many of the same line follow it that are only counted. `loose`: a line of text. */
  const lanes: { form: 0 | 1 | 2; name: string; under: number | null; near: number | null; said: Said | null; more?: number; loose: boolean }[] = [];
  /** The level of a heading of lanes that has headings below it which are not understood. */
  let divided = 0;
  let dropped = false, blanks = 0, near: Near = null, nearPass: number | null = null;
  const add = (form: 0 | 1 | 2, name: string, under: number | null, said: Said | null, loose = false): void => { if (lanes.length < SLIM_KEPT) lanes.push({ form, name, under, near: nearPass, said, loose }); else dropped = true; };

  const held: Holder[] = [], titled = lines.reduce((sum, { level }) => sum + (level === 1 ? 1 : 0), 0) === 1;
  const hold = (kind: Holder['kind'], at: { level: number; indent: number; list: boolean }, over: Partial<Holder> = {}): Holder => {
    const holder: Holder = { kind, level: at.level, indent: at.indent, list: at.list, flush: false, under: held.at(-1)?.under ?? null, blanks, said: null, put: null, body: 'none', name: '', from: lanes.length, cut: dropped, numbered: false, first: 0, sentence: false, plain: true, kept: 0, open: false, named: false, grouped: false, ...over };
    held.push(holder);
    return holder;
  };
  /** What was taken for lanes only led to them. */
  const takeBack = (at: Holder): void => { lanes.length = at.from; dropped = at.cut; at.body = 'none'; at.plain = true; };
  const drop = (): void => { const at = held.pop()!; if (at.kind === 'lanes' && at.body === 'text' && at.sentence && at.plain) takeBack(at); };

  /** One line of lanes is taken apart before any lane is cut, and one at a time: past the limit they are only counted. */
  const split = (at: Holder, line: string): void => {
    // A semicolon in brackets separates no lanes. No line holds this character of its own.
    const whole = line.includes('(') ? line.replace(/\([^()]*\)/g, brackets => brackets.replaceAll(';', '\u0001')) : line;
    for (let from = 0; from <= whole.length;) {
      const mark = whole.indexOf(';', from), end = mark < 0 ? whole.length : mark;
      const part = whole.slice(from, end).trim().slice(0, SLIM_LINE).replaceAll('\u0001', ';');
      if (from === 0 && at.kept > 0 && !at.open) { if (at.said && at.said.line.length < SLIM_LINE) at.said.text = at.said.line += ` ${part}`; }
      else if (at.kept === L.itemsPerPlan) { if (end > from) { const last = lanes.at(-1)!; last.more = (last.more ?? 0) + 1; } }
      else {
        at.said = null;
        if (namesLane(part)) { add(2, at.name, at.under, at.said = saying(part)); at.kept++; if (lanes.length === SLIM_KEPT && dropped) break; }
      }
      from = end + 1;
    }
    at.open = whole.endsWith(';'); at.blanks = blanks;
  };

  for (const [row, line] of lines.entries()) {
    const whole = slimWords(line.level ? line.heading : line.text), words = whole.slice(0, SLIM_LINE);
    if (/^[-*_=]{3,}$/.test(words) || /^\s*([-*_])(?:[ \t]*\1){2,}\s*$/.test(line.text)) {
      blanks++;
      // It ends lists and paragraphs, but may also stand between a label and what belongs to it.
      for (let top = held.at(-1); top && !(top.put || (top.level && top.kind !== 'lanes') || ((top.kind === 'notes' || top.level) && top.body === 'none')); top = held.at(-1)) drop();
      continue;
    }
    if (words === '') { blanks++; continue; }
    const list = !line.level && /^\s*(?:[-*+]|\d{1,3}[.)])[ \t]/.test(line.text), pass = SLIM_PASS.exec(words), number = pass && Number(pass[1]), isLane = SLIM_LANE.test(words);
    const wrapped = held.at(-1), told = wrapped && /^(?:next|goal|pass goal|current|pass)$/.test(wrapped.kind) ? wrapped.said : null;
    if (told && told.last === row - 1 && !line.level && !list && !words.startsWith('|') && !isLane && !pass && /^[ \t]*/.exec(line.text)![0].replaceAll('\t', '    ').length <= wrapped!.indent && slimWraps(lines[row - 1]!.text, line.text) && !slimLabel(words, false)) {
      more(told, words, false); told.last = row;
      // The list of passes is titled by this line.
      if (told.line.length < SLIM_LINE) told.line += ` ${words}`;
      continue;
    }
    // A sentence that begins with a pass speaks of it, and does not name it.
    const after = pass && words.slice(pass[0].length), next = after && /^ (\p{L}+)/u.exec(after)?.[1], namesPass = pass !== null && (!next || next === 'of' || /^\p{Lu}/u.test(next) || SLIM_STATES.has(next.toLowerCase()));
    // A line that is bold as a whole and has no value is a heading below all others, unless a label waits for it.
    const bold = !line.level && !list && !(held.at(-1)?.put && !slimLabel(words, true)) && /^\s*(\*\*|__)[^*_]+\1\s*$/.test(line.text) && (pass !== null || isLane || !words.includes(':')), level = bold ? 7 : line.level;
    const at = { level, indent: line.level ? 0 : /^[ \t]*/.exec(line.text)![0].replaceAll('\t', '    ').length, list };
    if (level) { near = null; nearPass = null; if (level <= divided) divided = 0; }
    /** A line that names a lane by itself: what stands in a list directly below it is not another lane. */
    const names = isLane || (!level && !list && (/^\s*(\*\*|__)[^*_:]+\1/.test(line.text) || /\(@[\w.-]+\)/.test(words)));
    for (let top = held.at(-1); top && !(level ? top.level > 0 && level > top.level : top.level || at.indent > top.indent || (at.indent === top.indent && (top.put ? !top.list || !list : top.flush && !top.list))); top = held.at(-1)) drop();
    const label = slimLabel(words, level > 0);

    let taken = false;
    for (let top = held.at(-1); top && !taken; top = held.at(-1)) {
      const deeper = !level && at.indent > top.indent, gap = blanks > top.blanks, flushLabel = label !== null && !list && !deeper;
      const goesOn = deeper && !list && top.said !== null && (top.list || !gap);
      // Below a line that is no point only the points go on after a blank line.
      if (top.kind === 'lane' && !deeper && top.flush && (!list || isLane || namesPass || label?.kind === 'lanes' || label?.kind === 'current')) drop();
      else if (top.kind === 'lane' && gap && !top.level && !top.list && !list) drop();
      else if (top.kind === 'lane') { more(top.said!, words, list || level > 0); taken = true; }
      else if (top.kind === 'other') { if (top.under !== SLIM_ELSEWHERE && (number !== null || label?.kind === 'current')) mentioned.add(number ?? SLIM_CURRENT); taken = true; }
      else if (top.kind === 'notes') {
        // Its points and paragraphs are its own, whatever they look like. A label of the plan beside it is not.
        if (flushLabel && (!level || bold)) { drop(); continue; }
        if (!top.level && !deeper && (list ? top.body === 'told' && gap : top.body === 'told' || top.body === 'list' || (top.body === 'text' && gap))) { drop(); continue; }
        if (!deeper && top.body !== 'told') top.body = list ? 'list' : 'text';
        if (!deeper) top.blanks = blanks;
        taken = true;
      } else if (top.kind === 'pass') {
        if (!goesOn || label || isLane) break;
        more(top.said!, words, false); top.said!.last = row; taken = true;
      } else if (top.kind === 'lanes') {
        if (label && !(label.other && (list || label.value !== ''))) {
          // It may stand between two lanes that have text of their own below them.
          if (top.named && !level && !list && label.kind !== 'lanes') { top.body = 'after'; top.blanks = blanks; break; }
          if (!list || top.level || !deeper || top.body !== 'list') { drop(); continue; }
          hold('other', at); taken = true; continue;
        }
        // `Running` and `Done` above lists of their own divide the lanes. After other lanes, such a list may be something else.
        if (!list && (level || words.endsWith(':')) && slimGroup(words) && (top.grouped || top.body === 'none' || (top.body === 'text' && top.sentence && top.plain))) {
          if (top.body === 'text' && top.sentence && top.plain) takeBack(top);
          top.body = 'none'; top.from = lanes.length; top.cut = dropped; top.grouped = true; top.said = null; top.blanks = blanks; taken = true; continue;
        }
        if (level || words.startsWith('|') || (list ? namesPass && !deeper : pass)) { if (top.body === 'text' && top.level && !top.named) takeBack(top); if (level && !pass && !SLIM_LANE_HEAD.test(words)) divided = top.level; drop(); continue; }
        if (list) {
          if (top.body === 'text' && !top.named) { if (top.level || !gap || (top.sentence && top.plain)) takeBack(top); else { drop(); continue; } }
          const numbered = /^\s*\d/.test(line.text);
          if (top.body === 'list' && top.numbered !== numbered && at.indent <= top.first) { drop(); continue; }
          // After a paragraph it may go on with the lanes or speak of something else.
          if (top.body === 'after') { dropped = true; hold('other', at); taken = true; continue; }
          if (top.body === 'none') { top.numbered = numbered; top.first = at.indent; }
          top.body = 'list';
        } else if (top.named && !names) {
          // Beside lanes that are named, other words are none. After a blank line below a mere label they may be anything.
          if (!/[.!?]$/.test(words) && (!gap || top.level)) dropped = true;
          top.body = 'after'; top.blanks = blanks; taken = true; continue;
        } else if ((top.body === 'list' || top.body === 'after') && !top.named) {
          if (top.level && !isLane && words.endsWith(':')) { top.body = 'after'; taken = true; continue; }
          if (isLane || /^[^:]{1,60}:(?: |$)/.test(words) || (gap && !top.level)) { drop(); continue; }
          if (gap) top.body = 'after'; else if (top.body === 'list' && top.said) more(top.said, words, false);
          taken = true; continue;
        } else {
          if (words.endsWith(':')) { if (top.body === 'none') { taken = true; continue; } if (top.level) { top.body = 'after'; taken = true; } else drop(); continue; }
          if (top.body === 'text' && gap && !(names && !top.plain)) {
            if (!(top.sentence && top.plain)) { if (top.level && !/[.!?]$/.test(words)) dropped = true; drop(); continue; }
            takeBack(top);
            if (!top.level) { drop(); continue; }
          }
          top.body = 'text'; top.sentence = /[.!?]$/.test(words); top.named ||= names; top.plain &&= !names && !/: | [-–—]{1,2} |;/.test(words);
        }
        top.blanks = blanks; top.said = null; taken = true;
        if (SLIM_NO_LANES.test(words)) { add(0, top.name, top.under, null); if (!list) { top.body = 'none'; top.from = lanes.length; } }
        else if (namesLane(words)) { const said = top.said = saying(words); add(0, top.name, top.under, said, !list); hold('lane', at, { said, flush: names && !list }); if (names && !list) near = { under: SLIM_ELSEWHERE }; }
      } else if (top.kind === 'line') {
        if (list && !label && !namesPass && top.kept < 2 && (deeper || top.level || !gap || top.kept === 0)) { takeBack(top); top.kind = 'lanes'; continue; }
        const goes = !level && !list && !label && !gap;
        if (goes && (top.open || (whole.includes(';') && !isLane && !pass && !/^[^:;]{1,60}: /.test(words)))) { split(top, whole); taken = true; }
        else if (goes && deeper && top.said) { more(top.said, words, false); taken = true; }
        else { if (isLane) takeBack(top); drop(); }
      } else if (top.put) {
        const { put } = top;
        top.put = null; top.blanks = blanks;
        // A step that is ticked or struck out is not the next one, whatever it begins with.
        if (top.kind === 'next' && list && /^\s*\S+[ \t]+(?:\[[xX]\]|~~)/.test(line.text)) { top.put = put; hold('other', at); taken = true; continue; }
        if (label) { if ((top.kind === 'next' && !list) || (!top.level && !deeper)) { drop(); continue; } break; }
        if (level) { if (top.kind === 'current' && pass) { put(words); hold('pass', at, { under: number }); taken = true; } else if (top.kind === 'next') taken = true; break; }
        if (words.startsWith('|') || (!list && words.endsWith(':'))) break;
        top.said = put(words); if (top.said) top.said.last = row; top.flush = top.kind === 'next' && list;
        taken = true;
      } else if (top.kind === 'next') {
        // What its points name is what is to be done, no pass or lane of now.
        if (!top.level && !deeper && !list) { drop(); continue; }
        if (label && !(list && deeper && !top.level)) { if (!list) { drop(); continue; } break; }
        if (list || level) hold('other', at); else if (goesOn) { more(top.said!, words, false); top.said!.last = row; }
        taken = true;
      } else {
        if (!goesOn || label || pass || isLane) break;
        more(top.said!, words, false); top.said!.last = row; taken = true;
      }
    }
    if (taken) continue;

    const under = held.at(-1)?.under ?? null;
    // The list of a pass begins directly below its line; its own points may have blank lines between them.
    if (near?.gap !== undefined && blanks > near.gap && !(list && near.listed)) near.own = undefined;
    if (near && list) near.listed = true;
    // The only heading of the first level is the title, whatever its words.
    if (label?.kind === 'notes' && level === 1 && titled) continue;
    // Below a heading such as History or Next pass, a label too speaks of another time.
    if (label?.kind === 'notes' && label.other && level) { hold('other', at, { under: SLIM_ELSEWHERE }); continue; }
    if (label?.kind === 'notes') { hold('notes', at, { flush: true, body: label.value === '' || level ? 'none' : 'told' }); continue; }
    if (label?.kind === 'lanes') {
      const over = { flush: true, name: label.name, under: label.of ?? under };
      // A number alone only counts them.
      if (label.value === '' || /^\d+$/.test(label.value)) hold('lanes', at, over);
      else if (SLIM_NO_LANES.test(label.value)) add(2, label.name, over.under, null);
      else split(hold('line', at, over), whole.slice(words.length - label.value.length));
      continue;
    }
    if (label) {
      const { kind } = label, ticked = kind === 'next' && list && /^\s*\S+[ \t]+\[[xX]\]/.test(line.text), its = kind !== 'current' && (near?.own === 'all' || (near?.own === 'points' && list)), mine = label.of ?? (its ? near!.under : under), beside = label.of === null && kind !== 'status' && kind !== 'current' && !its ? near : null;
      const put = (value: string): Said | null => {
        if (label.mute || ticked) return null;
        const said: Said = { ...saying(value), number: label.number ?? null, last: row }, group = `${kind} ${mine}`, key = `${group} ${beside?.under}`, place = places.get(group);
        if (!place) places.set(group, { first: beside, led: beside === null, several: false, apart: beside === null }); else if (beside === null) place.apart = true; else if (place.first === null) place.first = beside; else if (place.first !== beside) place.several = true;
        if (fields.size >= SLIM_KEPT && !fields.has(key)) dropped = true; else if (!fields.has(key)) fields.set(key, { kind, under: mine, near: beside, said });
        return said;
      };
      const holder = hold(kind, at, { under: kind === 'current' ? SLIM_CURRENT : under });
      if (label.value === '') holder.put = put; else { holder.said = put(label.value); holder.flush = kind === 'next' && label.value.endsWith(':'); }
      if (kind === 'current' && !level) { near = { under: SLIM_CURRENT }; nearPass = SLIM_CURRENT; }
      continue;
    }
    if (number !== null) {
      if (level || (at.indent < 2 && namesPass)) {
        const said: Said = { ...saying(words), last: row }, known = passes.get(number);
        if (!known || (known.line.length === SLIM_PASS.exec(known.line)![0].length && after !== '')) passes.set(number, said);
        hold('pass', at, { under: number, said: level ? null : said });
        if (!level) { near = { under: number, own: list ? undefined : 'points', gap: blanks }; nearPass = number; }
        continue;
      }
      mentioned.add(number);
    }
    if (level ? SLIM_LANE_HEAD.test(words) : isLane) {
      const said = saying(words);
      // The heading above it only divides the lanes.
      if (near?.cut === false) dropped = false;
      add(1, words.slice(0, 4), under, said);
      hold('lane', at, { said });
      if (!level) near = { under: SLIM_ELSEWHERE, own: list ? undefined : 'points', gap: blanks };
    } else if (list || (level && SLIM_LANE_ID.test(words))) {
      if (near?.cut !== undefined && near.own) dropped = true;
      hold('other', at);
    } else if (level > 1) {
      near = { under: SLIM_ELSEWHERE };
      // Below the heading of the lanes it may be the name of one, or divide them.
      if (divided) { near.own = bold ? 'points' : 'all'; near.cut = dropped; if (!bold) dropped = true; }
    }
  }
  while (held.length) drop();

  // Several fields of one kind, each after another pass or lane or below another heading, are what those say of themselves. One alone
  // is the plan's, or that of the pass it stands below.
  for (const [key, at] of fields) {
    const { first, led, several, apart } = places.get(key.slice(0, key.lastIndexOf(' ')))!;
    if (at.near ? several || apart : first && apart && !led && !several) at.under = at.near?.under ?? SLIM_ELSEWHERE;
  }
  if (new Set(lanes.flatMap(at => at.under === null && at.near !== null ? [at.near] : [])).size > 1) for (const at of lanes) at.under ??= at.near;
  return { passes, mentioned, fields, lanes, dropped };
}
export function readSlimProgress(text: string): PlanContent {
  const lines = linesOf(text), { passes, mentioned, fields, lanes, dropped } = slimFacts(lines);
  const field = (kind: SlimKind, mine: (under: number | null) => boolean): string | null => { for (const at of fields.values()) if (at.kind === kind && mine(at.under)) return said(at.said.text, T.goal); return null; };
  const unlessNone = (words: string | null): string | null => words === null || NOTHING.test(words) ? null : words;
  /** The passes that words name, and whether each may still be the current one. */
  const named = (words: string): Map<number, boolean> => {
    const states = new Map<number, boolean>();
    for (const [, before, first, second, other, over] of words.matchAll(SLIM_STATUS_PASS)) for (const number of [first, second ?? other]) if (number !== undefined) states.set(Number(number), !before && !over);
    return states;
  };
  const beside = [...fields.values()].find(at => at.kind === 'current')?.said.number ?? null;
  const written = field('current', () => true), stated = unlessNone(written), states = named(field('status', under => under === null) ?? '');
  const only = passes.size === 1 && [...mentioned].every(number => passes.has(number)) ? [...passes.keys()][0]! : null, [seen, running] = states.size === 1 ? [...states][0]! : [null, false];
  /** Two passes in the words about the current one leave open which it is, unless the second is over. */
  const statedNumber = (words: string): number | null => {
    const at = /^(?:pass )?#?(\d{1,3})(?![\w.]*\w)/i.exec(words), number = at && Number(at[1]), all = named(/^\d/.test(words) ? `pass ${words}` : words);
    if (all.size > 1 && [...all].some(([other, open]) => open !== (other === number))) return null;
    // The number beside the label holds where the words name no other pass.
    return beside === null || number === beside ? number : number === null && [...all.keys()].every(other => other === beside) ? beside : null;
  };
  // Never the first or the last of several: which one is current is only what the file says.
  const current = written !== null ? stated === null ? null : statedNumber(stated) : seen !== null && (running || seen === only) ? seen : states.size === 0 ? only : null;
  const here = (under: number | null): boolean => under === SLIM_CURRENT || (current !== null && under === current), title = current === null ? null : said(passes.get(current)?.text ?? `Pass ${current}`, T.goal);
  const pass: ProjectPlanPass = {
    name: stated !== null && !/^(?:pass )?#?\d{1,3}$/i.test(stated) ? stated : title,
    goal: unlessNone(field('pass goal', here) ?? field('pass goal', under => under === null) ?? field('goal', here) ?? (current === null && passes.size === 0 ? field('pass goal', () => true) : null)),
    next: unlessNone(field('next', under => under === null || here(under))),
  };

  // Where the current pass has no number, the lanes below its label are still its own.
  const own = lanes.some(at => at.under === SLIM_CURRENT), all = current === null && !own, mine = lanes.filter(at => all || at.under === null || here(at.under));
  const idOf = (at: (typeof lanes)[number]): string | null => SLIM_LANE_ID.exec(at.said!.line)?.[1]!.toLowerCase() || null;
  /** Which of the lanes told of are those of the plan or of one pass. */
  const choose = (mine: typeof lanes) => {
    // That there are none is said of the pass it stands below, or of the plan.
    const none = new Set(mine.filter(at => at.said === null).map(at => at.under)), every = none.has(null) || (none.size > 0 && !all);
    const forms = ([0, 1, 2] as const).map(form => mine.filter(at => at.form === form && at.said !== null && !(form === 1 && (every || none.has(at.under)))));
    // One line that names several lanes says which there are: lines `Lane A: …` elsewhere tell of them, unless there are more of those.
    const told = forms[2]!.filter(at => !SLIM_BARE.test(slimName(at.said!.line))).length;
    if (told > 1 && told >= new Set(forms[1]!.map(idOf)).size) forms[1] = [];
    // Lines `Lane A: …` below a label go on after a paragraph. A lane that is told of again, as in a log, is the same one.
    const ids = new Set<string>(), found = forms.find(at => at.length) ?? [], shown = (found === forms[0] && found.every(at => at.loose && idOf(at)) ? [...found, ...forms[1]!] : found).filter(at => {
      const id = idOf(at), key = `${current === null ? at.under : null} ${id}`;
      if (id === null) return true;
      if (ids.has(key) || ids.has(`null ${id}`) || (at.under === null && ids.has(id))) return false;
      ids.add(key).add(id);
      return true;
    });
    // Where every lane has a letter, a line with another one is a lane that is not among them.
    return { shown, counted: found.reduce((sum, { more = 0 }) => sum + more, 0), unread: found === forms[0] && found.length > 0 && found.every(idOf) && forms[1]!.some(at => !ids.has(idOf(at)!)) };
  };
  // Where it is open which pass is the current one and each has lanes of its own, each may tell of them in its own form.
  const byPass = new Map<number, typeof lanes>();
  if (all && mine.every(at => at.under !== null)) for (const at of mine) { const same = byPass.get(at.under!); if (same) same.push(at); else byPass.set(at.under!, [at]); }
  const chosen = (byPass.size ? [...byPass.values()] : [mine]).map(choose), shown = chosen.flatMap(at => at.shown), counted = chosen.reduce((sum, at) => sum + at.counted, 0), unread = chosen.some(at => at.unread);
  let items = shown.map(({ name, said }, at): RawItem => {
    // A lane past the limit is only counted.
    if (at >= L.itemsPerPlan) return raw(null, '', 'unknown', 'none');
    const item = raw(null, slimName(said!.line) || said!.line, 'unknown', 'none');
    item.details = [{ name: clean(name, T.detailName), text: clean(said!.text, T.detail) }];
    return item;
  });
  const goals = new Map<number, string>();
  for (const { kind, under, said: { text } } of fields.values()) { const goal = under !== null && under >= 0 && kind.endsWith('goal') && !goals.has(under) ? said(text, T.goal) : null; if (goal !== null) goals.set(under!, goal); }
  if (!items.length && passes.size > 1) items = [...passes].map(([number, said]) => {
    const label = said.line.slice(0, SLIM_PASS.exec(said.line)![0].length), title = slimName(said.line.slice(label.length).replace(/^ ?(?:of|\/) ?\d{1,3}\b/i, '').replace(/^[ :.–—-]+/, ''));
    const item = raw(title === '' ? null : label, title || label, 'unknown', 'none'), goal = goals.get(number);
    item.details = [{ name: 'Pass', text: clean(said.text, T.detail) }, ...(goal === undefined ? [] : [{ name: 'Goal', text: goal }])];
    return item;
  });
  const content = finish(items, { title: firstTitle(lines), goal: field('goal', under => under === null) ?? field('pass goal', under => under === null) ?? pass.goal, openspec: openspecOf(text) });
  const { counts, complete } = content;
  return { ...content, counts: { ...counts, total: counts.total + counted, unknown: counts.unknown + counted }, complete: complete && counted === 0 && !dropped && !unread, pass };
}
/**
 * The file of a finished run begins with this line, and the head that named the run may be gone. An open one says nothing: it may be
 * old.
 */
export const isSlimFinished = (text: string): boolean => {
  const rest = /^\s*(?:---\s+)?(?:[-*][ \t]+)?[*`]{0,3}status[*`]{0,3}:[*`]{0,3}[ \t]*[*`]{0,3}completed(?![\w-])([^\r\n]*)([\r\n])?/i.exec(text.slice(0, 200));
  // A line that goes on past what is looked at may say more.
  return rest !== null && (rest[2] !== undefined || text.length <= 200) && saysNoMore(rest[1]!);
};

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
