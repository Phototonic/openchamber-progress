import { readFileSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { childPlanProgressModules } from './child-plan-progress-modules.ts';
import * as i18n from '../../ui/shared/i18n.ts';
import * as format from '../../ui/shared/format.ts';
import * as model from '../../ui/shared/model.ts';
import * as readiness from '../../ui/shared/readiness.ts';
import * as live from '../../ui/shared/live.ts';
import * as scope from '../../ui/shared/scope.ts';

class Element {
  dataset: Record<string, string> = {};
  attributes: Record<string, string> = {};
  children: (Element | string)[] = [];
  listeners: Record<string, () => void> = {};
  className = ''; value = ''; title = ''; dateTime = '';
  classList = { add() {} };
  style: Record<string, string> = {};
  tagName: string;
  constructor(tagName = 'div') { this.tagName = tagName; }
  append(...nodes: (Element | string)[]) { this.children.push(...nodes); }
  prepend(...nodes: (Element | string)[]) { this.children.unshift(...nodes); }
  setAttribute(k: string, v: string) { this.attributes[k] = v; }
  getAttribute(k: string) { return this.attributes[k] ?? null; }
  addEventListener(k: string, run: () => void) { this.listeners[k] = run; }
  replaceChildren(...nodes: (Element | string)[]) { this.children = [...nodes]; }
  get textContent(): string { return this.children.map(n => typeof n === 'string' ? n : n.textContent).join(''); }
  set textContent(text: string) { this.children = [text]; }
  querySelector(selector: string): Element | null {
    for (const n of this.children) if (n instanceof Element) {
      if (selector === n.tagName || (selector === '.oc-sdk-trigger' && n.className === 'oc-sdk-trigger')) return n;
      const found = n.querySelector(selector); if (found) return found;
    }
    return null;
  }
  removeAttribute(k: string) { delete this.attributes[k]; }
  querySelectorAll() { return this.children.filter((n): n is Element => n instanceof Element); }
}

const load = (file: string, imports: Record<string, unknown>, extra = '') => {
  const exports: Record<string, any> = {};
  const code = ts.transpileModule(readFileSync(new URL(`../../ui/shared/${file}.ts`, import.meta.url), 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 },
  }).outputText;
  runInNewContext(code + extra, { exports, require: (name: string) => imports[name] ?? childPlanProgressModules[name] ?? {},
    document: { createElement: (tag: string) => new Element(tag), createElementNS: (_: string, tag: string) => new Element(tag) },
    performance: { now: () => 0 }, CSS: { escape: (s: string) => s }, HTMLButtonElement: Element, navigator: {},
  });
  return exports;
};
const primitives = load('primitives', { './i18n.ts': i18n });
const components = load('components', { './i18n.ts': i18n, './format.ts': format, './model.ts': model, './primitives.ts': primitives,
  './readiness.ts': readiness, './live.ts': live, './scope.ts': scope,
  '@openchamber/sdk/ui': {} }, '\nexports.rowFacts = rowFacts;');

type Blocker = { mode: 'direct' | 'parent-relay'; reporter: string; attributed: string };
/**
 * The provenance lines an opened blocked task shows, produced by the interface itself (`rowFacts`): the blocker
 * details' reporter and, optionally, the one task report with the same or another tuple. Session labels are the ids.
 */
export function provenanceLines(locale: 'en' | 'ru' | 'zh-CN', details: Blocker, report?: Blocker): string[] {
  const reportedBlocker = { state: 'reported', category: 'review', reason: 'Why', nextAction: 'Next', mode: details.mode, reporterSessionId: details.reporter, attributedSessionId: details.attributed };
  const item = { id: 'a', kind: 'task', title: 'Task', status: 'blocked', reportedBlocker };
  const contributions = report ? [{ revision: 1, mode: report.mode, reporterSessionId: report.reporter, attributedSessionId: report.attributed, itemIds: ['a'] }] : [];
  const p = { plan: { key: 'source/plan', sourceId: 'source', lifecycle: 'active' }, detail: { items: [item], links: [], contributions },
    env: { locale, boundSource: null }, entries: new Map(), unlocks: null, who: null, discoveries: new Map(), byId: new Map(),
    label: (id: string) => id, compareSession: null, trusted: false };
  const { dl } = components.rowFacts(p, { item, state: 'blocked', visibility: 'match' });
  const lines: string[] = [];
  const walk = (n: Element | string) => {
    if (typeof n === 'string') return;
    if (n.className === 'ap-rfacts-lines') for (const c of n.children) lines.push(typeof c === 'string' ? c : c.textContent);
    else n.children.forEach(walk);
  };
  walk(dl);
  return lines;
}
