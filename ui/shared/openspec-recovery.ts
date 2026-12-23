// Focus after Try again in OpenSpec changes, shared by the views, which never import each other.
import type { Handoff } from './view-context.ts';

export const READ_AGAIN = { en: 'OpenSpec changes read again', ru: 'Изменения OpenSpec прочитаны заново', 'zh-CN': '已重新读取 OpenSpec 变更' };

/**
 * For `recovers`: focus rests on the loading line `waiting` (a selector) while the part is read again, then goes to the first
 * painted hook of `landing`, else to the heading of Project plans. A reading that ended in a refusal says so itself, so nothing
 * is said for it here.
 */
export const openSpecRecovery = (waiting: string, ...landing: string[]): Handoff => ({
  waiting: root => root.querySelector<HTMLElement>(waiting),
  heading: root => {
    if (root.querySelector(waiting)) return null;
    for (const selector of [...landing.map(id => `[data-testid="${id}"]`), '[data-testid="tool-plans-heading"]', '[data-tool-plans] [data-testid="surface-panel-heading"]']) {
      const found = root.querySelector<HTMLElement>(selector);
      if (found) return found;
    }
    return null;
  },
  notice: (heading, locale = 'en') => heading.ownerDocument.querySelector('[data-testid="openspec-returned"],[data-testid="tool-plans-unavailable"]') ? '' : READ_AGAIN[locale],
});
