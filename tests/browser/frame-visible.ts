/** Whether a person can see a guest frame: some part of it is inside the window and inside every box that clips it,
 * and nothing covers the middle of that part. The host keeps closed panels loaded, so a loaded frame proves nothing.
 * It may also cut a panel off at a narrow window: the middle of the whole frame can then be off screen while the
 * panel is in plain sight, so only the visible part is tested.
 *
 * Runs inside the host page through its own source text, so it must not use anything from this module. */
export function frameVisible(this: Element): boolean {
  let { left, top, right, bottom } = this.getBoundingClientRect();
  const clip = (box: { left: number; top: number; right: number; bottom: number }) => {
    left = Math.max(left, box.left); top = Math.max(top, box.top);
    right = Math.min(right, box.right); bottom = Math.min(bottom, box.bottom);
  };
  clip({ left: 0, top: 0, right: innerWidth, bottom: innerHeight });
  for (let box = this.parentElement; box; box = box.parentElement)
    if (getComputedStyle(box).overflow !== 'visible') clip(box.getBoundingClientRect());
  return this.checkVisibility() && right > left && bottom > top && document.elementFromPoint((left + right) / 2, (top + bottom) / 2) === this;
}
