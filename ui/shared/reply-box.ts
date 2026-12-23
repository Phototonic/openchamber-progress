// The answer box of one waiting task: a growing field, one line and one button. DOM only; needs-you-reply.ts holds the text and
// decides what the button does. A repaint replaces the box, so the caret comes along; typing never repaints.
import { mountButton } from '@openchamber/sdk/ui';
import { el, testid, type Env } from './components.ts';
import type { InboxRowView } from './model.ts';
import { replyCopy, type Replies } from './needs-you-reply.ts';

let boxes = 0;
const painted = new WeakMap<Replies, { rowKey: string; field: HTMLTextAreaElement }>();

/** The answer box of one waiting task, or null where the frame offers none. A task has at most one box on screen. */
export function replyBox(row: InboxRowView, env: Env): HTMLElement | null {
  const replies = env.reply;
  if (!replies) return null;
  const c = replyCopy(env.locale), id = ++boxes;
  const box = testid(el('div', 'ap-reply'), 'needs-you-reply');
  box.dataset.info = `reply:${row.rowKey}`;
  const field = testid(el('textarea', 'ap-reply-field'), 'needs-you-reply-field');
  field.rows = 1; field.placeholder = c.placeholder; field.value = replies.view(row, env).text;
  field.setAttribute('aria-label', c.label(row.task.title));
  const foot = el('div', 'ap-reply-foot'), line = el('p', 'ap-note ap-reply-line'), holder = el('span');
  line.id = `ap-reply-line-${id}`; field.setAttribute('aria-describedby', line.id);
  let label = '';
  const mounted = mountButton(holder, { label, variant: 'outline', size: 'xs', onClick: () => { void replies.press(row, env, label); } }), button = holder.querySelector('button')!;
  const update = () => {
    const v = replies.view(row, env), busy = v.state === 'busy';
    label = v.button;
    mounted.update({ label });
    holder.dataset.testid = v.route === 'copy' ? 'needs-you-copy-reply' : 'needs-you-open-session';
    button.setAttribute('aria-disabled', String(v.disabled)); button.setAttribute('aria-busy', String(busy));
    field.readOnly = busy;
    line.textContent = v.line;
    line.dataset.testid = v.line === c.unavailable ? 'needs-you-session-unavailable' : 'needs-you-reply-line';
  };
  // Without `field-sizing` the field takes the height of its text here (inbox-style.ts limits both ways).
  const grow = () => { if (!CSS.supports('field-sizing', 'content')) { field.style.height = 'auto'; field.style.height = `${field.scrollHeight}px`; } };
  const reveal = () => {
    if (!field.isConnected || document.activeElement !== field) return;
    // Inside the rail's sheet only the list scrolls: the reading behind it stays where it is.
    const list = box.closest<HTMLElement>('[data-overlay-body]');
    if (!list) { box.scrollIntoView({ block: 'nearest' }); return; }
    const at = box.getBoundingClientRect(), view = list.getBoundingClientRect();
    const gap = Math.max(0, Math.min(8, (view.height - at.height) / 2));
    if (at.bottom + gap > view.bottom) list.scrollTop += at.bottom + gap - view.bottom; else if (at.top - gap < view.top) list.scrollTop -= view.top + gap - at.top;
  };
  field.addEventListener('input', () => { replies.type(row, field.value); update(); grow(); reveal(); });
  field.addEventListener('focus', reveal);
  // Escape closes the item, except while it belongs to an input method; no other key but Tab is anyone else's here.
  box.addEventListener('keydown', e => { if (e.isComposing || e.keyCode === 229 || e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation(); });
  foot.append(line, holder); box.append(field, foot);
  update();

  const before = painted.get(replies), old = before?.rowKey === row.rowKey && before.field.isConnected ? before.field : null;
  const top = old?.scrollTop ?? 0;
  if (old) field.setSelectionRange(old.selectionStart, old.selectionEnd, old.selectionDirection);
  painted.set(replies, { rowKey: row.rowKey, field });
  replies.onReveal = reveal;
  // Height and scroll need the attached field: this runs as soon as the paint has ended.
  queueMicrotask(() => { if (field.isConnected) { grow(); field.scrollTop = top; } });
  return box;
}
