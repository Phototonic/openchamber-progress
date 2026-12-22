// Setup's own block (`ui/shared/setup.ts`) painted on the fake page from one status read, for the setup
// copy and presentation tests. Layout, focus and fit use the rendered drivers.
import {parseSetup} from '../../ui/shared/adapter.ts';
import {createPage, type FakeElement} from './fake-page.ts';
import {setupRead} from './fixtures.ts';
import {loadUi} from './ui-modules.ts';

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

/** Every element at or under `node`, in document order. */
export const nodes = (node: FakeElement): FakeElement[] => [node, ...node.descendants()];
/** Each piece of text at or under `node`, in reading order. */
export const texts = (node: FakeElement) => nodes(node).map(n => n.ownText).filter(Boolean);
/** The same pieces, one per line, each after its hook or tag. A button's words follow the hook on its holder; a checkbox's are a `label`. */
export const lines = (node: FakeElement) => nodes(node).filter(n => n.ownText).map(n => {
  const button = n.closest('button');
  const name = button?.getAttribute('role') === 'checkbox' ? 'label' : n.dataset.testid ?? button?.dataset.testid ?? button?.parentElement?.dataset.testid;
  return `${name ?? n.tagName.toLowerCase()}: ${n.ownText}`;
}).join('\n');

/** Paints the block for a status read; `context` adds to the view context, `ui` changes the block's opening state. */
export function paintSetup(read: Record<string, unknown>, locale: string, context: Record<string, unknown> = {}, ui: (state: any, info: unknown) => void = () => {}) {
  const page = createPage(), {exports} = loadUi('ui/shared/setup.ts', {page});
  const info = parseSetup(JSON.stringify(setupRead(read))), state = exports.initialSetupUi();
  ui(state, info);
  const vc = {
    env: {locale}, ui: {setup: state}, setup: {state: 'ready', value: info}, ctx: {connection: {account: 'synthetic'}}, requestSetup() {}, handoff() {},
    updateUi(update: (ui: unknown) => object) { Object.assign(this.ui, update(this.ui)); },
    service() { throw new Error('unexpected service call'); }, ...context,
  };
  const paint = (): FakeElement => { const root = exports.setupBlock(vc); page.body.replaceChildren(root); return root; };
  const root = paint();
  return {
    exports, page, paint, all: nodes(root), text: texts(root).join(' '),
    /** The first paint's element with this hook. */
    node: (id: string) => root.hook(id)!, has: (id: string) => !!root.hook(id),
    /** Presses the control in the holder with this hook. */
    press(id: string) { root.querySelector(`[data-testid="${id}"] button`)!.click(); },
  };
}

export function renderSetup(options: RenderOptions = {}) {
  const configuration = options.configuration ?? 'configured', verified = options.verified ?? configuration === 'configured';
  const targets = {configRoot: '/example/config', dataRoot: '/example/data', storeRoot: '/example/store'};
  return paintSetup({
    configured: configuration === 'configured', separateLifecycle: false, captureEnabled: options.captureEnabled === undefined ? (verified ? true : null) : options.captureEnabled,
    verified, diagnostics: options.diagnostics ?? [],
    ...(options.review ? {targets} : {}),
    delivery: {kind: 'managed', revision: 1, configuration, migration: options.migration ?? 'none',
      mode: 'unknown', observation: options.observation ?? 'unknown', expectedVersion: null,
      ...(options.review ? {review: {expected: 'a'.repeat(64), targets, storeId: null, sourceId: null}} : {})},
  }, options.locale ?? 'en', options.open ? {env: {locale: options.locale ?? 'en', openLinkedWorkUrl: options.open}} : {},
  (ui, info) => { if (options.review) ui.managedReview = {action: options.review, result: info, opener: 'setup-disable'}; });
}
