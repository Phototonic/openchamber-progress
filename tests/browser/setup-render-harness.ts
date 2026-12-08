// Text-only renderer for the real Setup source (ui/shared/setup.ts), shared by the status-details unit
// test and the before/after text comparison. Nodes record their attributes and listeners so a control
// can be activated; layout, focus and fit use the rendered drivers.
import {readFileSync} from 'node:fs';
import {runInNewContext} from 'node:vm';
import ts from 'typescript';
import * as steps from '../../ui/shared/setup-steps.ts';
import * as copy from '../../ui/shared/managed-copy.ts';
import {resolveLanguage} from '../../ui/shared/i18n.ts';
import * as contract from '../../shared/managed-steps.ts';
import {parseSetup} from '../../ui/shared/adapter.ts';
import {setupRead} from './fixtures.ts';

export type Observation = 'unknown' | 'not-observed' | 'matching' | 'different';
export interface RenderOptions {
  locale?: string;
  configuration?: 'unconfigured' | 'configured' | 'invalid';
  migration?: 'none' | 'complete' | 'pending' | 'available' | 'conflict' | 'unavailable';
  observation?: Observation;
  verified?: boolean;
  captureEnabled?: boolean | null;
  diagnostics?: string[];
  /** Host opener; absent means the host offers none. */
  open?: (url: string) => void;
  /** A pending legacy review card (`setup-review`) for this managed action. */
  review?: 'managed-enable' | 'managed-disable' | 'managed-migrate';
}

export function renderSetup(options: RenderOptions = {}) {
  const locale = options.locale ?? 'en';
  const configuration = options.configuration ?? 'configured';
  const el = (tag: string, _class = '', text = ''): any => ({
    tag, class: _class, text, dataset: {} as Record<string, string>, attrs: {} as Record<string, string>, listeners: {} as Record<string, Array<() => void>>, children: [] as any[],
    set textContent(value: string) { this.text = value; },
    get childElementCount() { return this.children.length; },
    append(...children: any[]) { this.children.push(...children); },
    setAttribute(key: string, value: string) { this.attrs[key] = value; }, removeAttribute() {},
    addEventListener(type: string, fn: () => void) { (this.listeners[type] ??= []).push(fn); },
    click() { for (const fn of this.listeners.click ?? []) fn(); },
    querySelector: () => null,
  });
  const testid = (node: any, id: string) => { node.dataset.testid = id; return node; };
  const exports: any = {};
  const js = ts.transpileModule(readFileSync(new URL('../../ui/shared/setup.ts', import.meta.url), 'utf8'),
    {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText;
  runInNewContext(js, {exports, document: {visibilityState: 'visible'}, require: (name: string) => {
    if (name === '@openchamber/sdk/ui') return {
      mountBanner: (node: any, o: any) => node.append(el('p', '', o.title), el('p', '', o.body)),
      mountCheckbox: (node: any, o: any) => node.append(el('label', '', o.label)),
      mountTextField: (node: any, o: any) => node.append(el('label', '', o.label), el('p', '', o.helper)),
    };
    if (name === './components.ts') return {el, testid, partState: (id: string) => testid(el('p', '', id), id), button: (parent: any, id: string, label: string, click: () => void) => parent.append(Object.assign(testid(el('button', '', label), id), {click}))};
    if (name === './i18n.ts') return {resolveLanguage};
    if (name === './managed-copy.ts') return copy;
    if (name === './setup-steps.ts') return steps;
    if (name === './setup-style.ts') return {ensureSetupStyle() {}};
    if (name === '../../shared/managed-steps.ts') return contract;
    throw new Error(`Unexpected render dependency: ${name}`);
  }});
  const verified = options.verified ?? configuration === 'configured';
  const info = parseSetup(JSON.stringify(setupRead({
    configured: configuration === 'configured', separateLifecycle: false, captureEnabled: options.captureEnabled === undefined ? (verified ? true : null) : options.captureEnabled,
    verified, diagnostics: options.diagnostics ?? [],
    ...(options.review ? {targets: {configRoot: '/example/config', dataRoot: '/example/data', storeRoot: '/example/store'}} : {}),
    delivery: {kind: 'managed', revision: 1, configuration, migration: options.migration ?? (configuration === 'configured' ? 'none' : 'none'),
      mode: 'unknown', observation: options.observation ?? 'unknown', expectedVersion: null,
      ...(options.review ? {review: {expected: 'a'.repeat(64), targets: {configRoot: '/example/config', dataRoot: '/example/data', storeRoot: '/example/store'}, storeId: null, sourceId: null}} : {})},
  })));
  const ui = exports.initialSetupUi();
  if (options.review) ui.managedReview = {action: options.review, result: info, opener: 'setup-disable'};
  const vc = {
    env: {locale, ...(options.open ? {openLinkedWorkUrl: options.open} : {})}, ui: {setup: ui}, setup: {state: 'ready', value: info},
    ctx: {connection: {account: 'synthetic'}}, requestSetup() {},
    updateUi(update: (ui: unknown) => object) { Object.assign(this.ui, update(this.ui)); }, handoff() {},
    service() { throw new Error('unexpected service call'); },
  };
  const root = exports.setupBlock(vc);
  const nodes = (node: any): any[] => [node, ...node.children.flatMap((child: any) => typeof child === 'string' ? [{text: child, dataset: {}, children: []}] : nodes(child))];
  const all = nodes(root);
  const node = (id: string) => all.find(n => n.dataset.testid === id);
  /** Every text node, in order, one per line: the comparison format for before/after diffs. */
  const lines = () => all.filter(n => n.text).map(n => `${n.dataset.testid ?? n.tag}: ${n.text}`).join('\n');
  return {exports, all, nodes, node, has: (id: string) => !!node(id), lines, text: all.map(n => n.text).join(' ')};
}
