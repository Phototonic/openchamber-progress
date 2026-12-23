// The one stand-in page for UI tests: elements, selectors, events, focus, selection, scripted
// layout, animation frames and timers. It follows the browser where the interface depends on it (a
// moved node leaves its old parent, removing the focused subtree sends focus to the body, a disabled
// button ignores clicks) and throws on a selector it does not model, so a test cannot pass on a gap.
// Real layout, painting, accessibility trees and input belong to the rendered `*-qa.ts` drivers.
//
// Everything that links into the page keeps its links and state in private fields. To word a failed
// `assert.equal(a, b)`, Node prints both objects with every own property, 1,000 levels deep, and
// ignores custom inspection: on linked nodes that never ends and takes all memory. What it prints here
// is a short label (`FakeElement [<button data-testid="save"> "Save"] { serial: 12 }`), and the serial
// number keeps two different nodes unequal for `deepEqual` too.

// --- events ----------------------------------------------------------------------------------------

type EventInit = Record<string, unknown> & { bubbles?: boolean; cancelable?: boolean; isTrusted?: boolean };
type Listener = ((event: any) => unknown) | { handleEvent(event: any): unknown };
interface Registration { type: string; listener: Listener; capture: boolean; once: boolean }

/** Page events. Extra fields (`key`, `clientX`, `pointerId`) are taken from the init object as given. */
export class FakeEvent {
  readonly type: string;
  bubbles = false; cancelable = false; isTrusted = false; defaultPrevented = false;
  target: any = null; currentTarget: any = null; relatedTarget: any = null;
  stopped = false; stoppedNow = false;
  constructor(type: string, init: EventInit = {}) { this.type = type; Object.assign(this, init); }
  preventDefault() { if (this.cancelable) this.defaultPrevented = true; }
  stopPropagation() { this.stopped = true; }
  stopImmediatePropagation() { this.stopped = this.stoppedNow = true; }
  composedPath() { return this.target ? pathOf(this.target) : []; }
}

const NOT_BUBBLING = new Set(['focus', 'blur', 'toggle', 'load', 'scroll', 'pointerenter', 'pointerleave', 'mouseenter', 'mouseleave', 'resize']);

let serials = 0;
/** Listener bookkeeping for elements, the document, the window and media queries. */
export class FakeEventTarget {
  readonly serial = ++serials;
  #registrations: Registration[] = [];
  addEventListener(type: string, listener: Listener | null, options: boolean | { capture?: boolean; once?: boolean; signal?: AbortSignal; passive?: boolean } = {}) {
    if (!listener) return;
    const given = typeof options === 'boolean' ? { capture: options } : options;
    const { capture = false, once = false, signal } = given as { capture?: boolean; once?: boolean; signal?: AbortSignal };
    if (signal?.aborted || this.#registrations.some(r => r.type === type && r.listener === listener && r.capture === capture)) return;
    this.#registrations.push({ type, listener, capture, once });
    signal?.addEventListener('abort', () => this.removeEventListener(type, listener, capture));
  }
  removeEventListener(type: string, listener: Listener | null, options: boolean | { capture?: boolean } = {}) {
    const capture = typeof options === 'boolean' ? options : options.capture ?? false;
    this.#registrations = this.#registrations.filter(r => r.type !== type || r.listener !== listener || r.capture !== capture);
  }
  /** How many listeners wait for this event here. */
  listenerCount(type: string) { return this.#registrations.filter(r => r.type === type).length; }
  /** Runs the listeners in order. One that throws fails the test instead of being reported to the window. */
  protected notify(event: FakeEvent, capture: boolean) {
    for (const r of [...this.#registrations]) {
      if (r.type !== event.type || r.capture !== capture || !this.#registrations.includes(r)) continue;
      if (r.once) this.removeEventListener(r.type, r.listener, r.capture);
      event.currentTarget = this;
      if (typeof r.listener === 'function') r.listener.call(this, event); else r.listener.handleEvent(event);
      if (event.stoppedNow) return;
    }
    const handler = capture ? null : (this as Record<string, any>)[`on${event.type}`];
    if (typeof handler === 'function') { event.currentTarget = this; handler.call(this, event); }
  }
  dispatchEvent(event: FakeEvent) {
    event.target = this;
    const ancestors = pathOf(this).slice(1);
    for (const t of [...ancestors].reverse()) { if (event.stopped) break; t.notify(event, true); }
    if (!event.stopped) this.notify(event, true);
    if (!event.stoppedNow) this.notify(event, false);
    if (event.bubbles) for (const t of ancestors) { if (event.stopped) break; t.notify(event, false); }
    event.currentTarget = null;
    return !event.defaultPrevented;
  }
  /** Sends what a person's input would: trusted, cancelable, and bubbling where the browser's event does. */
  fire(type: string, init: EventInit = {}) {
    const event = new FakeEvent(type, { bubbles: !NOT_BUBBLING.has(type), cancelable: true, isTrusted: true, ...init });
    this.dispatchEvent(event);
    return event;
  }
}

/** The target and its ancestors; for a connected node, on to the document and the window. */
function pathOf(target: FakeEventTarget): FakeEventTarget[] {
  if (target instanceof FakeDocument) return [target, target.defaultView];
  if (!(target instanceof FakeNode)) return [target];
  const path: FakeEventTarget[] = [];
  for (let n: FakeNode | null = target; n; n = n.parentNode) path.push(n);
  if (path.at(-1) === target.ownerDocument.documentElement) path.push(target.ownerDocument, target.ownerDocument.defaultView);
  return path;
}

// --- selectors -------------------------------------------------------------------------------------

type Test = (n: FakeElement, scope: FakeElement | null) => boolean;
type Step = { test: Test; join: ' ' | '>' | '' };
const selectorCache = new Map<string, Step[][]>();
const PSEUDO: Record<string, Test> = {
  ':scope': (n, scope) => n === scope,
  ':disabled': n => n.disabled,
  ':checked': n => n.checked || n.selected,
  ':first-child': n => n.previousElementSibling === null,
  ':last-child': n => n.nextElementSibling === null,
};

/** Splits a selector list at its top-level commas. */
function splitList(text: string) {
  const parts: string[] = [];
  let depth = 0, quote = '', from = 0;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (c === '\\') { i++; continue; }
    if (quote) { if (c === quote) quote = ''; continue; }
    if (c === '"' || c === "'") quote = c;
    else if (c === '(' || c === '[') depth++;
    else if (c === ')' || c === ']') depth--;
    else if (c === ',' && !depth) { parts.push(text.slice(from, i)); from = i + 1; }
  }
  return [...parts, text.slice(from)];
}
const unescape = (s: string) => s.replace(/\\(?:([0-9a-f]{1,6}) ?|(.))/gi, (_, hex, char) => hex ? String.fromCodePoint(parseInt(hex, 16)) : char);
const NAME = String.raw`(?:[\w-]|[^\x00-\x7f]|\\[0-9a-fA-F]{1,6} ?|\\.)+`;
const PART = new RegExp(String.raw`^(?:(\*)|(${NAME})|\.(${NAME})|#(${NAME})|\[\s*([\w-]+)\s*(?:([~^$*]?=)\s*(?:"((?:[^"\\]|\\.)*)"|'((?:[^'\\]|\\.)*)'|(${NAME}))\s*)?\]|:not\(((?:[^()]|\([^()]*\))*)\)|(:[a-z-]+))`);

function compile(selector: string): Step[][] {
  const known = selectorCache.get(selector);
  if (known) return known;
  const unsupported = () => new Error(`The fake page does not support the selector ${JSON.stringify(selector)}`);
  const list = splitList(selector).map(one => {
    let rest = one.trim(), join: Step['join'] = '';
    if (!rest) throw unsupported();
    const steps: Step[] = [];
    while (rest) {
      const tests: Test[] = [];
      for (let m; (m = PART.exec(rest)); rest = rest.slice(m[0].length)) {
        const [, any, tag, cls, id, attr, op, double, single, bare, not, pseudo] = m;
        if (any) tests.push(() => true);
        else if (tag) { const name = unescape(tag).toUpperCase(); tests.push(n => n.tagName.toUpperCase() === name); }
        else if (cls) { const name = unescape(cls); tests.push(n => n.classList.contains(name)); }
        else if (id) { const name = unescape(id); tests.push(n => n.id === name); }
        else if (attr) { const want = unescape(double ?? single ?? bare ?? ''); tests.push(n => attributeMatches(n.getAttribute(attr), op, want)); }
        else if (not !== undefined) { const inner = compile(not); tests.push((n, scope) => !matchesAny(n, inner, scope)); }
        else { const test = PSEUDO[pseudo!]; if (!test) throw unsupported(); tests.push(test); }
      }
      if (!tests.length) throw unsupported();
      steps.push({ join, test: (n, scope) => tests.every(t => t(n, scope)) });
      if (!rest) break;
      const gap = /^\s*(>)\s*|^\s+/.exec(rest);
      if (!gap) throw unsupported();
      join = gap[1] ? '>' : ' '; rest = rest.slice(gap[0].length);
      if (!rest) throw unsupported();
    }
    return steps;
  });
  selectorCache.set(selector, list);
  return list;
}
function attributeMatches(value: string | null, op: string | undefined, want: string) {
  if (value === null) return false;
  if (op === undefined) return true;
  if (op === '=') return value === want;
  if (op === '~=') return value.split(/\s+/).includes(want);
  return !!want && (op === '^=' ? value.startsWith(want) : op === '$=' ? value.endsWith(want) : value.includes(want));
}
function matchesSteps(n: FakeElement, steps: Step[], at: number, scope: FakeElement | null): boolean {
  if (!steps[at]!.test(n, scope)) return false;
  if (at === 0) return true;
  if (steps[at]!.join === '>') return !!n.parentElement && matchesSteps(n.parentElement, steps, at - 1, scope);
  for (let p = n.parentElement; p; p = p.parentElement) if (matchesSteps(p, steps, at - 1, scope)) return true;
  return false;
}
const matchesAny = (n: FakeElement, list: Step[][], scope: FakeElement | null) => list.some(steps => matchesSteps(n, steps, steps.length - 1, scope));

// --- nodes -----------------------------------------------------------------------------------------

export class FakeNode extends FakeEventTarget {
  readonly #owner: FakeDocument;
  #parent: FakeNode | null = null;
  #children: FakeNode[] = [];
  constructor(owner: FakeDocument) { super(); this.#owner = owner; }
  get ownerDocument() { return this.#owner; }
  get parentNode(): FakeNode | null { return this.#parent; }
  /** A copy, so a test cannot change the tree through it. */
  get childNodes(): FakeNode[] { return [...this.#children]; }
  get parentElement(): FakeElement | null { return this.parentNode instanceof FakeElement ? this.parentNode : null; }
  get firstChild(): FakeNode | null { return this.#children[0] ?? null; }
  get lastChild(): FakeNode | null { return this.#children.at(-1) ?? null; }
  get nextSibling(): FakeNode | null { return this.sibling(1); }
  get previousSibling(): FakeNode | null { return this.sibling(-1); }
  private sibling(step: number) { if (!this.#parent) return null; const all = this.#parent.#children; return all[all.indexOf(this) + step] ?? null; }
  getRootNode(): FakeNode { let n: FakeNode = this; while (n.parentNode) n = n.parentNode; return n; }
  get isConnected(): boolean { return this.getRootNode() === this.ownerDocument.documentElement; }
  contains(n: unknown): boolean { for (let x = n instanceof FakeNode ? n : null; x; x = x.parentNode) if (x === this) return true; return false; }
  hasChildNodes() { return this.childNodes.length > 0; }
  get textContent(): string { return this.#children.map(n => n.textContent).join(''); }
  set textContent(text: string) { this.ownerDocument.textWrites.push({ node: this, text: String(text ?? '') }); this.replaceChildren(...((text ?? '') === '' ? [] : [String(text)])); }
  /** Its text without its child elements'. */
  get ownText() { return this.childNodes.filter(n => n instanceof FakeText).map(n => n.textContent).join(''); }
  /** The elements below this one, in document order. */
  descendants(): FakeElement[] { return this.#children.flatMap(n => n instanceof FakeElement ? [n, ...n.descendants()] : []); }

  private adopt(nodes: (FakeNode | string)[]): FakeNode[] {
    return nodes.flatMap((n): FakeNode[] => n instanceof FakeFragment ? [...n.childNodes] : n instanceof FakeNode ? [n] : [new FakeText(this.ownerDocument, String(n))]);
  }
  private place(nodes: FakeNode[], before: FakeNode | null, keepFocus = false) {
    if (before && before.parentNode !== this) throw new Error('The reference node is not a child of this node.');
    for (const n of nodes) {
      if (n.contains(this)) throw new Error('A node cannot contain itself.');
      if (n === before) before = n.nextSibling;
      n.detach(keepFocus);
      this.#children.splice(before ? this.#children.indexOf(before) : this.#children.length, 0, n);
      n.#parent = this;
    }
  }
  /** Leaves the parent. Focus inside the leaving subtree goes back to the body, without a blur event. */
  private detach(keepFocus = false) {
    if (!this.#parent) return;
    const holdsFocus = !keepFocus && this.contains(this.ownerDocument.activeElement);
    this.#parent.#children = this.#parent.#children.filter(n => n !== this);
    this.#parent = null;
    if (holdsFocus) this.ownerDocument.dropFocus();
  }
  append(...nodes: (FakeNode | string)[]) { this.place(this.adopt(nodes), null); }
  prepend(...nodes: (FakeNode | string)[]) { const all = this.adopt(nodes); this.place(all, this.childNodes.find(n => !all.includes(n)) ?? null); }
  appendChild<T extends FakeNode>(n: T) { this.append(n); return n; }
  insertBefore<T extends FakeNode>(n: T, before: FakeNode | null) { this.place(this.adopt([n]), before); return n; }
  /** Moves a node without losing its focus. Like the browser, it refuses to move one into or out of the page. */
  moveBefore(n: FakeNode, before: FakeNode | null) {
    if (n.isConnected !== this.isConnected) throw new Error('moveBefore cannot move a node into or out of the page.');
    this.place([n], before, true);
  }
  removeChild<T extends FakeNode>(n: T) { if (n.parentNode !== this) throw new Error('The node is not a child of this node.'); n.remove(); return n; }
  replaceChild<T extends FakeNode>(n: FakeNode, old: T) { this.place(this.adopt([n]), old); if ((old as FakeNode) !== n) old.remove(); return old; }
  replaceChildren(...nodes: (FakeNode | string)[]) { const all = this.adopt(nodes); for (const n of [...this.childNodes]) n.detach(); this.place(all, null); }
  remove() { this.detach(); }
  before(...nodes: (FakeNode | string)[]) { this.parentNode?.place(this.adopt(nodes), this); }
  after(...nodes: (FakeNode | string)[]) { const all = this.adopt(nodes); let next = this.nextSibling; while (next && all.includes(next)) next = next.nextSibling; this.parentNode?.place(all, next); }
  replaceWith(...nodes: (FakeNode | string)[]) { const all = this.adopt(nodes); this.parentNode?.place(all, this); if (!all.includes(this)) this.detach(); }
}

export class FakeText extends FakeNode {
  #data: string;
  constructor(owner: FakeDocument, data: string) { super(owner); this.#data = data; }
  get nodeType() { return 3; }
  get nodeName() { return '#text'; }
  get data() { return this.#data; }
  set data(text: string) { this.#data = text; }
  get textContent() { return this.data; }
  set textContent(text: string) { this.data = text ?? ''; }
  get nodeValue() { return this.data; }
  set nodeValue(text: string) { this.data = text; }
  cloneNode() { return new FakeText(this.ownerDocument, this.data); }
  get [Symbol.toStringTag]() { return JSON.stringify(this.#data.slice(0, 60)); }
}

export class FakeFragment extends FakeNode {
  get nodeType() { return 11; }
  get children() { return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement); }
  querySelectorAll(selector: string) { const list = compile(selector); return this.descendants().filter(n => matchesAny(n, list, null)); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
}

const camel = (s: string) => s.replace(/-([a-z])/g, (_, c: string) => c.toUpperCase());
const dataName = (key: string | symbol) => `data-${String(key).replace(/[A-Z]/g, c => `-${c.toLowerCase()}`)}`;

/** `data-*` attributes under their script names. */
const datasetOf = (n: FakeElement) => new Proxy({} as Record<string, string | undefined>, {
  get: (_, key) => typeof key === 'string' ? n.getAttribute(dataName(key)) ?? undefined : undefined,
  set: (_, key, value) => { n.setAttribute(dataName(key), value); return true; },
  has: (_, key) => typeof key === 'string' && n.hasAttribute(dataName(key)),
  deleteProperty: (_, key) => { n.removeAttribute(dataName(key)); return true; },
  ownKeys: () => n.getAttributeNames().filter(name => name.startsWith('data-')).map(name => camel(name.slice(5))),
  getOwnPropertyDescriptor: (_, key) => typeof key === 'string' && n.hasAttribute(dataName(key))
    ? { configurable: true, enumerable: true, writable: true, value: n.getAttribute(dataName(key)) } : undefined,
});

/** Inline style as a plain record; nothing is computed from a stylesheet. */
class FakeStyle {
  [property: string]: any;
  setProperty(name: string, value: string | null) { const key = name.startsWith('--') ? name : camel(name); if (value === null || value === '') delete this[key]; else this[key] = String(value); }
  getPropertyValue(name: string): string { return this[name.startsWith('--') ? name : camel(name)] ?? ''; }
  removeProperty(name: string) { const old = this.getPropertyValue(name); this.setProperty(name, null); return old; }
}

/** Script properties that are attributes underneath. */
const STRINGS = { id: 'id', title: 'title', type: 'type', href: 'href', rel: 'rel', target: 'target', lang: 'lang', dir: 'dir', name: 'name', placeholder: 'placeholder',
  autocomplete: 'autocomplete', dateTime: 'datetime', htmlFor: 'for', className: 'class', scope: 'scope', src: 'src', alt: 'alt', role: 'role' } as const;
const BOOLEANS = { hidden: 'hidden', disabled: 'disabled', open: 'open', readOnly: 'readonly', required: 'required', multiple: 'multiple', inert: 'inert' } as const;
export interface FakeElement extends Record<keyof typeof STRINGS, string>, Record<keyof typeof BOOLEANS, boolean> {}

const FOCUSABLE_TAGS = new Set(['BUTTON', 'INPUT', 'SELECT', 'TEXTAREA', 'SUMMARY']);
export interface Box { left: number; top: number; width: number; height: number }

/** Plain properties of an element and what they start as. */
const STATE = {
  value: '', checked: false, indeterminate: false, selected: false, rows: 0, cols: 0, spellcheck: true, draggable: false,
  selectionStart: 0, selectionEnd: 0, selectionDirection: 'none', scrollTop: 0, scrollLeft: 0, scrollWidth: 0, scrollHeight: 0,
  clientWidth: 0, clientHeight: 0, offsetWidth: 0, offsetHeight: 0, offsetTop: 0, offsetLeft: 0,
};
type State = typeof STATE;
export interface FakeElement extends State {}

export class FakeElement extends FakeNode {
  readonly #tag: string;
  readonly #namespace: string;
  readonly #dataset = datasetOf(this);
  readonly #style = new FakeStyle();
  readonly #attrs = new Map<string, string>();
  readonly #captured = new Set<number>();
  readonly #scrolled: unknown[] = [];
  #state = STATE;
  #box: Box = { left: 0, top: 0, width: 0, height: 0 };
  static {
    for (const key of Object.keys(STATE) as (keyof State)[]) Object.defineProperty(this.prototype, key, {
      configurable: true, get(this: FakeElement) { return this.#state[key]; },
      set(this: FakeElement, value: never) { if (this.#state === STATE) this.#state = { ...STATE }; this.#state[key] = value; },
    });
  }

  constructor(owner: FakeDocument, tag: string, namespace = 'http://www.w3.org/1999/xhtml') {
    super(owner);
    this.#namespace = namespace;
    this.#tag = namespace.endsWith('xhtml') ? tag.toUpperCase() : tag;
  }
  get nodeType() { return 1; }
  get tagName() { return this.#tag; }
  get namespaceURI() { return this.#namespace; }
  get dataset() { return this.#dataset; }
  get style() { return this.#style; }
  /** What `getBoundingClientRect` answers. */
  get box() { return this.#box; }
  set box(box: Box) { this.#box = box; }
  /** The arguments of each `scrollIntoView` call, in order. */
  get scrolledIntoView() { return this.#scrolled; }
  get nodeName() { return this.tagName; }
  get localName() { return this.tagName.toLowerCase(); }

  // attributes
  setAttribute(name: string, value: unknown) { this.#attrs.set(name.toLowerCase(), String(value)); }
  getAttribute(name: string) { return this.#attrs.get(name.toLowerCase()) ?? null; }
  hasAttribute(name: string) { return this.#attrs.has(name.toLowerCase()); }
  removeAttribute(name: string) { this.#attrs.delete(name.toLowerCase()); }
  toggleAttribute(name: string, on = !this.hasAttribute(name)) { if (!on) this.removeAttribute(name); else if (!this.hasAttribute(name)) this.setAttribute(name, ''); return on; }
  getAttributeNames() { return [...this.#attrs.keys()]; }
  get attributes() { return [...this.#attrs].map(([name, value]) => ({ name, value })); }
  get classList() {
    const names = () => this.className.split(/\s+/).filter(Boolean);
    const write = (next: string[]) => { this.className = [...new Set(next)].join(' '); };
    return {
      add: (...add: string[]) => write([...names(), ...add]),
      remove: (...drop: string[]) => write(names().filter(n => !drop.includes(n))),
      contains: (name: string) => names().includes(name),
      toggle: (name: string, on = !names().includes(name)) => { write(on ? [...names(), name] : names().filter(n => n !== name)); return on; },
    };
  }
  get tabIndex() { const given = this.getAttribute('tabindex'); return given !== null ? Number(given) : this.takesFocus ? 0 : -1; }
  set tabIndex(n: number) { this.setAttribute('tabindex', n); }

  // tree
  get children() { return this.childNodes.filter((n): n is FakeElement => n instanceof FakeElement); }
  get childElementCount() { return this.children.length; }
  get firstElementChild(): FakeElement | null { return this.children[0] ?? null; }
  get lastElementChild(): FakeElement | null { return this.children.at(-1) ?? null; }
  get nextElementSibling(): FakeElement | null { const all = this.parentElement?.children; return all?.[all.indexOf(this) + 1] ?? null; }
  get previousElementSibling(): FakeElement | null { const all = this.parentElement?.children; return all?.[all.indexOf(this) - 1] ?? null; }
  /** For comparing two paintings; it is not parsed back, so the page cannot assign it. */
  get innerHTML(): string { return this.childNodes.map(n => n instanceof FakeElement ? n.outerHTML : n.textContent).join(''); }
  get outerHTML(): string { return `<${this.localName}${this.attributes.map(a => ` ${a.name}="${a.value}"`).join('')}>${this.innerHTML}</${this.localName}>`; }
  cloneNode(deep = false): FakeElement {
    const copy = this.ownerDocument.createElementNS(this.namespaceURI, this.tagName);
    for (const { name, value } of this.attributes) copy.setAttribute(name, value);
    Object.assign(copy.style, this.style);
    if (deep) copy.append(...this.childNodes.map(n => (n as FakeElement | FakeText).cloneNode(true)));
    return copy;
  }

  // lookup
  matches(selector: string) { return matchesAny(this, compile(selector), this); }
  closest(selector: string): FakeElement | null { const list = compile(selector); for (let n: FakeElement | null = this; n; n = n.parentElement) if (matchesAny(n, list, this)) return n; return null; }
  querySelectorAll(selector: string) { const list = compile(selector); return this.descendants().filter(n => matchesAny(n, list, this)); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  /** Test shorthands, not page features: the first element below with this test id, and all of them. */
  hook(id: string) { return this.descendants().find(n => n.dataset.testid === id) ?? null; }
  hooks(id: string) { return this.descendants().filter(n => n.dataset.testid === id); }

  // focus and input
  private get takesFocus() { return FOCUSABLE_TAGS.has(this.tagName) || (this.tagName === 'A' && this.hasAttribute('href')); }
  /** Not hidden by an attribute, nor by a closed `details` (whose first summary stays visible). */
  private get rendered() {
    for (let n: FakeElement | null = this, child: FakeElement | null = null; n; child = n, n = n.parentElement) {
      if (n.hidden || n.inert) return false;
      if (child && n.tagName === 'DETAILS' && !n.open && child !== n.children.find(c => c.tagName === 'SUMMARY')) return false;
    }
    return true;
  }
  get focusable() { return this.isConnected && !this.disabled && (this.takesFocus || this.hasAttribute('tabindex')) && this.rendered; }
  focus() { if (this.focusable) this.ownerDocument.moveFocus(this); }
  blur() { if (this.ownerDocument.activeElement === this) this.ownerDocument.moveFocus(null); }
  /** A person's click: nothing on a disabled control, then the browser's own effect unless it was prevented. */
  click(init: EventInit = {}) {
    if (this.disabled) return;
    const toggles = this.tagName === 'INPUT' && (this.type === 'checkbox' || this.type === 'radio'), was = this.checked;
    if (toggles) this.checked = this.type === 'radio' || !was;
    const event = this.fire('click', { detail: 1, ...init });
    if (toggles && event.defaultPrevented) this.checked = was;
    else if (toggles && this.checked !== was) { this.fire('input'); this.fire('change'); }
    const details = this.tagName === 'SUMMARY' ? this.parentElement : null;
    if (details?.tagName === 'DETAILS' && !event.defaultPrevented) { details.open = !details.open; details.fire('toggle'); }
  }
  select() { this.setSelectionRange(0, this.value.length); }
  setSelectionRange(start: number, end: number, direction = 'none') { this.selectionStart = start; this.selectionEnd = end; this.selectionDirection = direction; }
  setPointerCapture(id: number) { this.#captured.add(id); }
  hasPointerCapture(id: number) { return this.#captured.has(id); }
  releasePointerCapture(id: number) { if (this.#captured.delete(id)) this.fire('lostpointercapture', { pointerId: id }); }

  /** Pointer and mouse input carries the primary button, one pointer and the middle of the element's box unless given. */
  override fire(type: string, init: EventInit = {}) {
    if (!/^(?:pointer|mouse|click|contextmenu|lostpointercapture)/.test(type)) return super.fire(type, init);
    if (type !== 'click') this.ownerDocument.pointerOver = this;
    const { left, top, width, height } = this.box;
    return super.fire(type, { button: 0, pointerId: 1, pointerType: 'mouse', clientX: left + width / 2, clientY: top + height / 2, ...init });
  }

  // layout
  getBoundingClientRect() { const { left, top, width, height } = this.box; return { x: left, y: top, left, top, width, height, right: left + width, bottom: top + height }; }
  getClientRects() { return this.isConnected && this.rendered ? [this.getBoundingClientRect()] : []; }
  getAnimations(): unknown[] { return []; }
  scrollIntoView(options?: unknown) { this.scrolledIntoView.push(options); }
  scrollTo(x: number | { left?: number; top?: number }, y?: number) {
    const to = typeof x === 'number' ? { left: x, top: y } : x;
    if (to.left !== undefined) this.scrollLeft = to.left;
    if (to.top !== undefined) this.scrollTop = to.top;
  }
  /** What a failed comparison prints: the tag, what names the element, and the start of its text. */
  get [Symbol.toStringTag]() {
    const named = ['id', 'data-testid', 'class', 'role', 'aria-label'].flatMap(name => this.hasAttribute(name) ? [` ${name}="${this.getAttribute(name)!.slice(0, 60)}"`] : []);
    return `<${this.localName}${named.join('')}> ${JSON.stringify(this.textContent.slice(0, 60))}`;
  }
}
for (const [property, name] of Object.entries(STRINGS)) Object.defineProperty(FakeElement.prototype, property, {
  configurable: true, get(this: FakeElement) { return this.getAttribute(name) ?? ''; }, set(this: FakeElement, value: unknown) { this.setAttribute(name, value); },
});
for (const [property, name] of Object.entries(BOOLEANS)) Object.defineProperty(FakeElement.prototype, property, {
  configurable: true, get(this: FakeElement) { return this.hasAttribute(name); }, set(this: FakeElement, value: unknown) { this.toggleAttribute(name, !!value); },
});

export class FakeDocument extends FakeEventTarget {
  readonly #view: FakeWindow;
  readonly #root: FakeElement;
  readonly #head: FakeElement;
  readonly #body: FakeElement;
  readonly #textWrites: { node: FakeNode; text: string }[] = [];
  #focused: FakeElement | null = null;
  #pointerOver: FakeElement | null = null;
  visibilityState: 'visible' | 'hidden' = 'visible';
  /** Whether this frame owns the keyboard: what `hasFocus()` answers. */
  frameFocused = true;
  constructor(view: FakeWindow) {
    super();
    this.#view = view;
    this.#root = this.createElement('html');
    this.#head = this.createElement('head');
    this.#body = this.createElement('body');
    this.#root.append(this.#head, this.#body);
  }
  get defaultView() { return this.#view; }
  get documentElement() { return this.#root; }
  get head() { return this.#head; }
  get body() { return this.#body; }
  /** Every text an element was given, in order. */
  get textWrites() { return this.#textWrites; }
  get hidden() { return this.visibilityState === 'hidden'; }
  get activeElement(): FakeElement { return this.#focused ?? this.body; }
  get scrollingElement() { return this.documentElement; }
  hasFocus() { return this.frameFocused; }
  createElement(tag: string) { return new FakeElement(this, tag); }
  createElementNS(namespace: string, tag: string) { return new FakeElement(this, tag, namespace); }
  createTextNode(text: string) { return new FakeText(this, text); }
  createDocumentFragment() { return new FakeFragment(this); }
  getElementById(id: string) { return this.documentElement.descendants().find(n => n.id === id) ?? null; }
  querySelectorAll(selector: string) { const list = compile(selector); return [this.documentElement, ...this.documentElement.descendants()].filter(n => matchesAny(n, list, null)); }
  querySelector(selector: string) { return this.querySelectorAll(selector)[0] ?? null; }
  contains(n: unknown) { return n === this || this.documentElement.contains(n); }
  getSelection() { return this.defaultView.selection; }
  /** The element the last pointer event went to. */
  get pointerOver() { return this.#pointerOver; }
  set pointerOver(n: FakeElement | null) { this.#pointerOver = n; }
  /** The last element painted whose box holds the point; without scripted boxes, the one under the pointer. */
  elementFromPoint(x: number, y: number) {
    return this.documentElement.descendants().filter(({ box }) => x >= box.left && x < box.left + box.width && y >= box.top && y < box.top + box.height).at(-1) ?? this.pointerOver;
  }
  /** The browser's focus steps. Tests and the page use `focus()` and `blur()` on an element. */
  moveFocus(next: FakeElement | null) {
    const old = this.#focused;
    if (old === next) return;
    this.#focused = null;
    if (old) { old.fire('blur', { relatedTarget: next }); old.fire('focusout', { relatedTarget: next }); }
    if (!next || this.#focused) return;
    this.#focused = next;
    next.fire('focus', { relatedTarget: old }); next.fire('focusin', { relatedTarget: old });
  }
  dropFocus() { this.#focused = null; }
}

/** The page's selection, as a test scripts it. */
export class FakeSelection {
  text = ''; anchorNode: FakeNode | null = null; focusNode: FakeNode | null = null; anchorOffset = 0; focusOffset = 0;
  get isCollapsed() { return !this.text; }
  get rangeCount() { return this.anchorNode ? 1 : 0; }
  get type() { return this.text ? 'Range' : this.anchorNode ? 'Caret' : 'None'; }
  set(node: FakeNode, text: string) { this.anchorNode = this.focusNode = node; this.text = text; }
  getRangeAt() { const at = this.anchorNode!; return { startContainer: at, endContainer: this.focusNode!, toString: () => this.text, intersectsNode: (n: FakeNode) => n.contains(at) || at.contains(n) }; }
  removeAllRanges() { this.text = ''; this.anchorNode = this.focusNode = null; }
  toString() { return this.text; }
}

class FakeMediaQuery extends FakeEventTarget {
  readonly media: string;
  matches = false;
  constructor(media: string) { super(); this.media = media; }
}

export class FakeWindow extends FakeEventTarget {
  innerWidth = 1024; innerHeight = 768; devicePixelRatio = 1;
  frameElement: unknown = null;
  ResizeObserver: unknown = null;
  readonly #selection = new FakeSelection();
  readonly #document: FakeDocument = new FakeDocument(this);
  readonly #queries = new Map<string, FakeMediaQuery>();
  get selection() { return this.#selection; }
  get document() { return this.#document; }
  /** No media query matches until a test says so with `setMedia`. */
  matchMedia = (query: string) => {
    if (!this.#queries.has(query)) this.#queries.set(query, new FakeMediaQuery(query));
    return this.#queries.get(query)!;
  };
  setMedia(query: string, matches: boolean) {
    const q = this.matchMedia(query);
    if (q.matches === matches) return;
    q.matches = matches; q.fire('change', { matches, media: query });
  }
  getSelection = () => this.#selection;
}

// --- the page --------------------------------------------------------------------------------------

/** `CSS.escape` for the characters test ids and keys can hold. */
const cssEscape = (s: string) => [...String(s)].map((c, i) => /[\w-]|[^\x00-\x7f]/.test(c) && !(i === 0 && /\d/.test(c)) ? c : /[\da-f]|\s/i.test(c) ? `\\${c.codePointAt(0)!.toString(16)} ` : `\\${c}`).join('');

/** `instanceof HTMLButtonElement` and its kind, answered by tag. */
const tagClass = (tag: string) => class { static [Symbol.hasInstance](n: unknown) { return n instanceof FakeElement && n.tagName === tag; } };

export type FakePage = ReturnType<typeof createPage>;

/**
 * One fresh page. `globals` are the names a module loaded on it sees instead of Node's own.
 * Its clock (timers and `performance.now()`) stands still and its frames wait: `advance(ms)` and
 * `flushFrames()` move them. `Date` stays Node's unless a test replaces it.
 */
export function createPage() {
  const window = new FakeWindow();
  const { document } = window;
  let serial = 0, now = 1000;
  const frames = new Map<number, (time: number) => void>();
  const timers = new Map<number, { at: number; ms: number; repeats: boolean; run: () => void }>();
  const delays: number[] = [];
  const timer = (repeats: boolean) => (run: (...args: unknown[]) => void, ms = 0, ...args: unknown[]) => {
    delays.push(ms);
    timers.set(++serial, { at: now + Math.max(0, ms), ms, repeats, run: () => run(...args) });
    return serial;
  };
  const clear = (id?: number) => { if (id !== undefined) timers.delete(id); };
  const observers = new Set<ResizeObserver>();
  class ResizeObserver {
    readonly targets = new Set<FakeElement>();
    readonly callback: (entries: unknown[], observer: unknown) => void;
    constructor(callback: ResizeObserver['callback']) { this.callback = callback; observers.add(this); }
    observe(n: FakeElement) { this.targets.add(n); }
    unobserve(n: FakeElement) { this.targets.delete(n); }
    disconnect() { this.targets.clear(); }
  }
  window.ResizeObserver = ResizeObserver;
  const globals: Record<string, unknown> = {
    window, document, navigator: {}, innerWidth: window.innerWidth, innerHeight: window.innerHeight,
    addEventListener: window.addEventListener.bind(window), removeEventListener: window.removeEventListener.bind(window), dispatchEvent: window.dispatchEvent.bind(window),
    Node: FakeNode, Text: FakeText, Element: FakeElement, HTMLElement: FakeElement, DocumentFragment: FakeFragment,
    HTMLButtonElement: tagClass('BUTTON'), HTMLInputElement: tagClass('INPUT'), HTMLTextAreaElement: tagClass('TEXTAREA'), HTMLSelectElement: tagClass('SELECT'),
    HTMLDetailsElement: tagClass('DETAILS'), HTMLAnchorElement: tagClass('A'), HTMLFormElement: tagClass('FORM'), HTMLLIElement: tagClass('LI'), HTMLStyleElement: tagClass('STYLE'),
    Event: FakeEvent, CustomEvent: FakeEvent, KeyboardEvent: FakeEvent, MouseEvent: FakeEvent, PointerEvent: FakeEvent, FocusEvent: FakeEvent,
    ResizeObserver, CSS: { escape: cssEscape, supports: () => true },
    getComputedStyle: (n: FakeElement) => n.style, matchMedia: window.matchMedia, getSelection: window.getSelection,
    requestAnimationFrame: (run: (time: number) => void) => { frames.set(++serial, run); return serial; }, cancelAnimationFrame: (id: number) => { frames.delete(id); },
    setTimeout: timer(false), clearTimeout: clear, setInterval: timer(true), clearInterval: clear,
    performance: { now: () => now, mark() {}, measure() {} },
    fetch: () => { throw new Error('The fake page has no network.'); },
  };
  const advance = (ms: number) => {
    const end = now + ms;
    for (;;) {
      const next = [...timers].filter(([, t]) => t.at <= end).sort((a, b) => a[1].at - b[1].at || a[0] - b[0])[0];
      if (!next) break;
      const [id, t] = next;
      now = Math.max(now, t.at);
      if (t.repeats) t.at = now + Math.max(1, t.ms); else timers.delete(id);
      t.run();
    }
    now = end;
  };
  return {
    window, document, globals, body: document.body,
    /** An element, optionally with a class and text. It is not on the page until something appends it. */
    el(tag: string, className = '', text = '') { const n = document.createElement(tag); if (className) n.className = className; if (text) n.textContent = text; return n; },
    get pendingFrames() { return frames.size; },
    /** The timers waiting, or those set for this delay. */
    pendingTimers(ms?: number) { return [...timers.values()].filter(t => ms === undefined || t.ms === ms).length; },
    /** Runs the frames requested so far; the ones they request wait for the next call. Newest first shows that an older one cannot win. */
    flushFrames(newestFirst = false) { const due = [...frames.values()]; if (newestFirst) due.reverse(); frames.clear(); for (const run of due) run(now); },
    /** Moves the page's timers on. Due ones run in time order, including those they start. */
    advance,
    /** Moves the clock to the latest waiting timer set for one of these delays, so that it runs. */
    reach(...ms: number[]) {
      const at = [...timers.values()].filter(t => ms.includes(t.ms)).at(-1)?.at;
      if (at === undefined) throw new Error(`No timer of ${ms.join(' or ')} ms is waiting.`);
      advance(at - now);
    },
    /** Every delay a timer was set for, in order, also those that ran or were cleared. */
    delays,
    /** Every text set on a matching element, in order: what a live region would have said. Clearing it says nothing. */
    spoken: (selector: string) => document.textWrites.filter(({ node, text }) => text && node instanceof FakeElement && node.matches(selector)).map(w => w.text),
    /** Tells the resize observers of these elements. */
    resized(...nodes: FakeElement[]) {
      for (const observer of observers) {
        const entries = nodes.filter(n => observer.targets.has(n)).map(target => ({ target, contentRect: target.getBoundingClientRect() }));
        if (entries.length) observer.callback(entries, observer);
      }
    },
    /** Shows or hides the page and tells its listeners. */
    show(visible: boolean) { document.visibilityState = visible ? 'visible' : 'hidden'; document.fire('visibilitychange'); },
    /** For a test that imports a module natively: these page names are Node globals until the test ends. */
    install(t: { after(run: () => void): void }, names = ['document', 'window', 'HTMLElement', 'Node', 'Element']) {
      for (const name of names) {
        const old = Object.getOwnPropertyDescriptor(globalThis, name);
        Object.defineProperty(globalThis, name, { configurable: true, writable: true, value: globals[name] });
        t.after(() => { if (old) Object.defineProperty(globalThis, name, old); else Reflect.deleteProperty(globalThis, name); });
      }
    },
  };
}
