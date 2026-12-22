import { after, test } from 'node:test';
import assert from 'node:assert/strict';
import { createOverlayOwner, overlayDomId, type OverlayRequest } from '../../ui/shared/overlay.ts';
import { createPage, type FakeElement } from './fake-page.ts';

// The owner's state rules without a DOM: what opens, what closes, what a late reply may do. The
// painted dialog and sheet (keyboard, focus, repaint) are exercised in a real browser by
// tests/browser/design-primitives-qa.ts.

const dialog: OverlayRequest = { id: 'summary', kind: 'dialog', opener: 'more-trigger' };
const sheet: OverlayRequest = { id: 'needs-you', kind: 'sheet', opener: 'needs-you-toggle' };

function owner(opts: { painted?: Set<string> } = {}) {
  const log: string[] = [];
  const painted = opts.painted ?? new Set(['more-trigger', 'needs-you-toggle']);
  const o = createOverlayOwner({ repaint: () => log.push('repaint'), focus: id => { log.push(`focus:${id}`); return painted.has(id); } });
  return { o, log, painted };
}

test('open records the overlay, asks for a repaint and hands out a live token', () => {
  const { o, log } = owner();
  o.setReading('plan-a');
  const token = o.open(dialog);
  assert.equal(o.isOpen('summary'), true);
  assert.equal(o.current()?.kind, 'dialog');
  assert.equal(o.current()?.pendingHeading, true, 'an explicit open owes the heading one focus');
  assert.equal(o.live(token), true);
  assert.deepEqual(log, ['repaint']);
});

test('one overlay at a time: opening another replaces it, retires its token and moves no focus', () => {
  const { o, log } = owner();
  o.setReading('plan-a');
  const first = o.open(dialog);
  const second = o.open(sheet);
  assert.equal(o.isOpen('summary'), false);
  assert.equal(o.isOpen('needs-you'), true);
  assert.equal(o.live(first), false);
  assert.equal(o.live(second), true);
  assert.equal(log.some(entry => entry.startsWith('focus:')), false);
});

test('close returns focus to the opener by test ID, repaints and retires the token', () => {
  const { o, log } = owner();
  o.setReading('plan-a');
  const token = o.open(dialog);
  log.length = 0;
  assert.equal(o.close('summary'), true);
  assert.deepEqual(log, ['focus:more-trigger', 'repaint'], 'focus moves while the opener of the old paint still exists');
  assert.equal(o.isOpen('summary'), false);
  assert.equal(o.live(token), false);
  assert.equal(o.close('summary'), false, 'closing a closed overlay is a no-op');
});

test('closing another id leaves the open overlay alone', () => {
  const { o, log } = owner();
  o.setReading('plan-a');
  const token = o.open(sheet);
  log.length = 0;
  assert.equal(o.close('summary'), false);
  assert.equal(o.live(token), true);
  assert.deepEqual(log, []);
});

test('close without returnFocus moves no focus', () => {
  const { o, log } = owner();
  o.setReading('plan-a');
  o.open(sheet);
  log.length = 0;
  o.close('needs-you', false);
  assert.deepEqual(log, ['repaint']);
});

test('toggle opens, then closes with focus on the entry', () => {
  const { o, log } = owner();
  o.setReading('plan-a');
  assert.equal(o.toggle(sheet), true);
  assert.equal(o.isOpen('needs-you'), true);
  log.length = 0;
  assert.equal(o.toggle(sheet), false);
  assert.equal(o.isOpen('needs-you'), false);
  assert.deepEqual(log, ['focus:needs-you-toggle', 'repaint']);
});

test('a change of reading closes the overlay, moves no focus and retires every token', () => {
  const { o, log } = owner();
  assert.equal(o.setReading('plan-a'), false, 'nothing was open');
  const token = o.open(dialog);
  log.length = 0;
  assert.equal(o.setReading('plan-a'), false, 'the same reading keeps it');
  assert.equal(o.live(token), true);
  assert.equal(o.setReading('plan-b'), true);
  assert.equal(o.isOpen('summary'), false);
  assert.equal(o.live(token), false);
  assert.equal(o.reading, 'plan-b');
  assert.deepEqual(log, [], 'setReading runs inside a paint: no repaint, no focus move');
});

test('a late reply cannot reopen or reuse an overlay after the reading changed or it was reopened', () => {
  const { o } = owner();
  o.setReading('plan-a');
  const stale = o.open(dialog);
  o.setReading('plan-b');
  const fresh = o.open(dialog);
  assert.equal(o.live(stale), false, 'the old reply belongs to the retired reading');
  assert.equal(o.live(fresh), true);
  o.close('summary');
  o.open(dialog);
  assert.equal(o.live(fresh), false, 'a reopened overlay is a new one');
  assert.equal(o.live(null), false);
  assert.equal(o.live(undefined), false);
});

test('note keeps scroll and focus for the open overlay only', () => {
  const { o } = owner();
  o.setReading('plan-a');
  o.open(sheet);
  o.note('needs-you', { scroll: 120, inside: true, focus: { testid: 'inbox-row', index: -1 } });
  assert.equal(o.current()?.scroll, 120);
  assert.equal(o.current()?.inside, true);
  o.note('summary', { scroll: 7 });
  assert.equal(o.current()?.scroll, 120, 'another id is ignored');
  o.close('needs-you');
  o.note('needs-you', { scroll: 9 });
  assert.equal(o.current(), null);
});

test('a disposed owner opens nothing and asks for no repaint', () => {
  const { o, log } = owner();
  o.setReading('plan-a');
  o.open(dialog);
  o.dispose();
  log.length = 0;
  const token = o.open(dialog);
  assert.equal(o.isOpen('summary'), false);
  assert.equal(o.live(token), false);
  assert.deepEqual(log, []);
});

test('overlay DOM ids are stable and safe for aria-controls', () => {
  assert.equal(overlayDomId('needs-you'), 'ap-overlay-needs-you');
  assert.equal(overlayDomId('a b/c'), 'ap-overlay-a-b-c');
});

// commit() reads the document's focus and the painted overlay, here on the fake page.
const page = createPage();
page.install({ after });
const asRoot = (node: FakeElement) => node as unknown as ParentNode;
/** One painted overlay with a heading, a scrolling body and these controls, each counting the times it takes focus. The body scrolls no further than `clamp`. */
function paintedOverlay(id: string, names: string[] = [], clamp = Infinity) {
  const part = (hook: string) => {
    const node = Object.assign(page.el('button'), { focused: 0 });
    node.setAttribute(hook, ''); node.addEventListener('focus', () => { node.focused++; });
    return node;
  };
  const root = page.el('div'), node = page.el('div'), elsewhere = page.el('button');
  const heading = part('data-overlay-heading'), body = page.el('div');
  const controls = Object.fromEntries(names.map(name => { const control = part('data-control'); control.dataset.testid = name; return [name, control]; }));
  let top = 0;
  Object.defineProperty(body, 'scrollTop', { get: () => top, set: (v: number) => { top = Math.min(v, clamp); } });
  node.dataset.overlayId = id; body.setAttribute('data-overlay-body', '');
  body.append(...Object.values(controls)); node.append(heading, body); root.append(node);
  page.body.replaceChildren(root, elsewhere);
  return { root: asRoot(root), heading, body, controls, away: () => (page.document.activeElement as FakeElement).blur(), elsewhere: () => elsewhere.focus() };
}
const nothing = asRoot(page.el('div'));

test('commit: explicit open focuses the heading once; a later repaint does not', () => {
  const { o } = owner();
  o.setReading('plan-a');
  const view = paintedOverlay('summary');
  view.away();
  o.open(dialog);
  o.commit(view.root);
  assert.equal(view.heading.focused, 1);
  view.away();
  o.commit(view.root);
  assert.equal(view.heading.focused, 1, 'a repaint of the same reading is not an explicit open');
});

test('commit: scroll is put back, and focus inside is restored only when the repaint lost it', () => {
  const { o } = owner();
  o.setReading('plan-a');
  const view = paintedOverlay('summary', ['summary-copy']);
  const copy = view.controls['summary-copy']!;
  o.open(dialog);
  o.commit(view.root);
  o.note('summary', { scroll: 80, inside: true, focus: { testid: 'summary-copy', index: -1 } });
  view.away();
  o.commit(view.root);
  assert.equal(view.body.scrollTop, 80);
  assert.equal(copy.focused, 1, 'focus was inside and the repaint dropped it to the body');
  view.elsewhere();
  o.commit(view.root);
  assert.equal(copy.focused, 1, 'focus the reader moved elsewhere is never taken');
  o.note('summary', { inside: false });
  view.away();
  o.commit(view.root);
  assert.equal(copy.focused, 1, 'focus that was never inside is not pulled in');
});

test('commit: Close returns focus to an opener that was not painted when the overlay closed', () => {
  const painted = new Set<string>();
  const focusLog: string[] = [];
  const o = createOverlayOwner({ focus: id => { focusLog.push(id); return painted.has(id); } });
  const view = paintedOverlay('summary');
  o.setReading('plan-a');
  o.open(dialog);
  o.close('summary');
  assert.deepEqual(focusLog, ['more-trigger'], 'not painted yet: the return waits for the next paint');
  painted.add('more-trigger');
  view.away();
  o.commit(nothing);
  assert.deepEqual(focusLog, ['more-trigger', 'more-trigger']);
  o.commit(nothing);
  assert.deepEqual(focusLog, ['more-trigger', 'more-trigger'], 'and only once');
});

test('commit: a pending return does not take focus the reader already moved', () => {
  const painted = new Set<string>();
  const focusLog: string[] = [];
  const o = createOverlayOwner({ focus: id => { focusLog.push(id); return painted.has(id); } });
  const view = paintedOverlay('summary');
  o.setReading('plan-a');
  o.open(dialog);
  o.close('summary');
  painted.add('more-trigger');
  view.elsewhere();
  o.commit(nothing);
  assert.deepEqual(focusLog, ['more-trigger']);
});

test('commit: a pending return waits until the frame has removed the overlay', () => {
  const painted = new Set<string>();
  const focusLog: string[] = [];
  const o = createOverlayOwner({ focus: id => { focusLog.push(id); return painted.has(id); } });
  const view = paintedOverlay('summary');
  o.setReading('plan-a');
  o.open(dialog);
  view.away();
  o.close('summary');
  painted.add('more-trigger');
  o.commit(view.root);
  assert.deepEqual(focusLog, ['more-trigger'], 'a commit for a paint that still holds the overlay leaves the return waiting');
  o.commit(nothing);
  assert.deepEqual(focusLog, ['more-trigger', 'more-trigger'], 'the paint that removed it takes it');
});

test('close: a late close never takes focus from a field the reader clicked into', () => {
  const { o, log } = owner();
  const view = paintedOverlay('summary');
  o.setReading('plan-a');
  o.open(dialog);
  view.elsewhere();
  log.length = 0;
  assert.equal(o.close('summary'), true);
  assert.deepEqual(log, ['repaint'], 'focus is elsewhere and was never in the overlay: no focus call');
  o.commit(nothing);
  assert.deepEqual(log, ['repaint'], 'and no retry');
});

test('close: focus held by the overlay, or lost to the body, does return', () => {
  const held = owner(), lost = owner();
  const view = paintedOverlay('summary');
  held.o.setReading('plan-a'); lost.o.setReading('plan-a');
  held.o.open(dialog); lost.o.open(dialog);
  view.elsewhere();
  held.o.note('summary', { inside: true });
  held.log.length = 0;
  held.o.close('summary');
  assert.deepEqual(held.log, ['focus:more-trigger', 'repaint']);
  view.away();
  lost.log.length = 0;
  lost.o.close('summary');
  assert.deepEqual(lost.log, ['focus:more-trigger', 'repaint']);
});

test('close: an opener that is not painted falls back to the caller-supplied test ID', () => {
  const log: string[] = [];
  const o = createOverlayOwner({ fallback: 'plan-title', focus: id => { log.push(id); return id === 'plan-title'; } });
  paintedOverlay('summary').away();
  o.setReading('plan-a');
  o.open(dialog);
  o.close('summary');
  assert.deepEqual(log, ['more-trigger'], 'close tries only the opener, so a later-painted opener can still win');
  o.commit(nothing);
  assert.deepEqual(log, ['more-trigger', 'more-trigger', 'plan-title'], 'the retry after the repaint falls back');
});

test('close: an opener painted only by the repaint wins over the fallback', () => {
  const log: string[] = [];
  let painted = false;
  const o = createOverlayOwner({ fallback: 'plan-title', focus: id => { log.push(id); return id === 'more-trigger' ? painted : id === 'plan-title'; } });
  paintedOverlay('summary').away();
  o.setReading('plan-a');
  o.open(dialog);
  o.close('summary');
  painted = true;
  o.commit(nothing);
  assert.deepEqual(log, ['more-trigger', 'more-trigger']);
});

test('close: with no opener and no fallback nothing throws and nothing is claimed', () => {
  const log: string[] = [];
  const o = createOverlayOwner({ focus: id => { log.push(id); return false; } });
  paintedOverlay('summary').away();
  o.setReading('plan-a');
  o.open(dialog);
  assert.doesNotThrow(() => o.close('summary'));
  o.commit(nothing);
  o.commit(nothing);
  assert.deepEqual(log, ['more-trigger', 'more-trigger'], 'one retry, then the return is dropped');
});

test('close: a throwing focus does not stop the repaint', () => {
  const log: string[] = [];
  const o = createOverlayOwner({ repaint: () => log.push('repaint'), focus: () => { throw new Error('focus failed'); } });
  paintedOverlay('summary').away();
  o.setReading('plan-a');
  o.open(dialog);
  log.length = 0;
  assert.throws(() => o.close('summary'), /focus failed/);
  assert.deepEqual(log, ['repaint']);
  assert.equal(o.isOpen('summary'), false);
});

test('open: a throwing repaint leaves nothing half open', () => {
  const o = createOverlayOwner({ repaint: () => { throw new Error('paint failed'); } });
  o.setReading('plan-a');
  assert.throws(() => o.open(dialog), /paint failed/);
  assert.equal(o.isOpen('summary'), false);
  assert.equal(o.current(), null);
});

test('commit: an explicit-open heading focus does not outlive a paint that never drew the overlay', () => {
  const { o } = owner();
  o.setReading('plan-a');
  const view = paintedOverlay('summary');
  view.away();
  o.open(dialog);
  o.commit(nothing);
  assert.equal(o.current()?.pendingHeading, false);
  o.commit(view.root);
  assert.equal(view.heading.focused, 0, 'a later paint is an ordinary repaint');
});

test('commit: a clamped scroll restore does not overwrite the saved offset', () => {
  const { o } = owner();
  o.setReading('plan-a');
  const view = paintedOverlay('summary', [], 40);
  o.open(dialog);
  o.note('summary', { scroll: 80 });
  o.commit(view.root);
  assert.equal(view.body.scrollTop, 40, 'the fresh body can only reach 40');
  o.note('summary', { scroll: 40 });
  assert.equal(o.current()?.scroll, 80, 'the echo of our own restore is not the reader scrolling');
  o.note('summary', { scroll: 10 });
  assert.equal(o.current()?.scroll, 10, 'a later scroll is the reader');
});
