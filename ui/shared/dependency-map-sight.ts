// When a map's canvas is on screen for the first time. A closed rail and a board behind another view may be laid out, and
// measured, at a size that nobody ever sees; only the browser's own intersection knows.

/** `seen`: the canvas is on screen; returns whether that settles it. Until then every paint's new canvas is watched, and nothing after. */
export function firstSight(seen: () => boolean) {
  let settled = false;
  const observer = typeof IntersectionObserver === 'function' ? new IntersectionObserver(entries => {
    if (entries.some(entry => entry.isIntersecting)) see();
  }) : null;
  const see = () => { if (!settled && (settled = seen())) observer?.disconnect(); };
  return {
    watch(canvas: Element) {
      if (settled) return;
      observer?.disconnect();
      // Where the browser cannot tell, a measured canvas counts as seen.
      if (observer) observer.observe(canvas); else see();
    },
    pause() { observer?.disconnect(); },
    /** Another reading: its canvas has not been seen yet. */
    forget() { settled = false; observer?.disconnect(); },
  };
}
