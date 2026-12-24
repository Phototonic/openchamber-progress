// The answer box of one waiting task: a growing field, one line and one button. DOM only; needs-you-reply.ts holds the text and
// decides what the button does. A repaint replaces the box, so the caret comes along; typing never repaints.
import { mountButton } from '@openchamber/sdk/ui';
import { el, testid, type Env } from './components.ts';
import type { InboxRowView } from './model.ts';
import { replyCopy, type Replies } from './needs-you-reply.ts';

let boxes = 0;
const painted = new WeakMap<Replies, Map<string, HTMLTextAreaElement>>();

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
  // Its own hook: the holder's changes with the route, and focus is found again by hook.
  button.dataset.testid = 'needs-you-reply-press';
  button.setAttribute('aria-describedby', line.id);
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
    const at = box.getBoundingClientRect(), view = list.getBoundingClientRect(), before = list.scrollTop;
    if (at.height > view.height) {
      // No room for all of it (a phone on its side): the last line, where the person types, and as much below it as fits.
      const last = field.getBoundingClientRect().bottom - parseFloat(getComputedStyle(field).lineHeight);
      list.scrollTop += Math.min(at.bottom - view.bottom, last - view.top);
    } else {
      const gap = Math.min(8, (view.height - at.height) / 2);
      if (at.bottom + gap > view.bottom) list.scrollTop += at.bottom + gap - view.bottom; else if (at.top - gap < view.top) list.scrollTop -= view.top + gap - at.top;
    }
    // The sheet restores the last scroll it was told of. The browser's own event can come after the next paint.
    if (list.scrollTop !== before) list.dispatchEvent(new Event('scroll'));
  };
  field.addEventListener('input', () => { replies.type(row, field.value); update(); grow(); reveal(); });
  field.addEventListener('focus', reveal);
  // It looks like one field, so all of it is one. Not while its line is being selected.
  box.addEventListener('click', e => { if (e.target !== field && !holder.contains(e.target as Node) && !String(getSelection() ?? '')) field.focus({ preventScroll: true }); });
  // Escape closes the item, except while it belongs to an input method; no other key but Tab is anyone else's here.
  box.addEventListener('keydown', e => { if (e.isComposing || e.keyCode === 229 || e.key !== 'Escape' && e.key !== 'Tab') e.stopPropagation(); });
  foot.append(line, holder); box.append(field, foot);
  update();

  // Another task's box can be on screen too: one in the Needs you list, one in the map's details.
  const fields = painted.get(replies) ?? new Map<string, HTMLTextAreaElement>(), before = fields.get(row.rowKey), old = before?.isConnected ? before : null;
  const top = old?.scrollTop ?? 0;
  if (old) field.setSelectionRange(old.selectionStart, old.selectionEnd, old.selectionDirection);
  painted.set(replies, fields.set(row.rowKey, field));
  replies.reveals.set(row.rowKey, reveal);
  // Height and scroll need the attached field: this runs as soon as the paint has ended.
  queueMicrotask(() => {
    if (field.isConnected) { grow(); field.scrollTop = top; }
    for (const [key, other] of fields) if (!other.isConnected) { fields.delete(key); replies.reveals.delete(key); }
  });
  return box;
}
