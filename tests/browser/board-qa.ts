// Shared real-input reachability for the board's on-demand controls. This does not
// change filter values, select a plan, or invoke guest event handlers directly.
import { javascriptLiteral } from '../../shared/javascript-literal.ts';

export const BOARD_FILTERS_TRIGGER = '[data-testid="board-filters-trigger"]';
export const BOARD_FILTERS = '[data-testid="board-filters"]';
export const BOARD_FILTERS_CLOSE = '[data-testid="board-filters-close"] button';
const BOARD_LOADING = '[data-testid="state-loading"]';

export function boardInput(q: {
  guest: <T = any>(surface: string, code: string) => Promise<T>;
  wait: (surface: string, condition: string, what?: string) => Promise<unknown>;
  click: (surface: string, selector: string) => Promise<void>;
  key?: (key: string, times?: number) => Promise<void>;
}, frame = 'page') {
  const guest = <T = any>(code: string) => q.guest<T>(frame, code);
  const wait = (condition: string, what: string) => q.wait(frame, condition, what);
  const click = (selector: string) => q.click(frame, selector);
  const visible = (selector: string) => `(()=>{const n=d.querySelector(${javascriptLiteral(selector)});return !!n&&!n.closest('[hidden]')&&n.getClientRects().length>0})()`;
  async function openFilters() {
    // While a list loads, the bar has no search field and Filters stands in its place, so a press
    // aimed then can land on the field once the list is there.
    await wait(`${visible(BOARD_FILTERS_TRIGGER)}&&!${visible(BOARD_LOADING)}`, 'Filters trigger after any scoped-list loading paint');
    if (!await guest<boolean>(`return ${visible(BOARD_FILTERS)}`)) {
      await click(BOARD_FILTERS_TRIGGER);
      await wait(visible(BOARD_FILTERS), 'Filters open through its trigger');
    }
  }
  async function closeFilters() {
    if (await guest<boolean>(`return ${visible(BOARD_FILTERS)}`)) {
      await click(BOARD_FILTERS_CLOSE);
      await wait(`!${visible(BOARD_FILTERS)}`, 'Filters closed through Close');
    }
  }
  /** Opens only the needed project's Finished fold when the row is already in
   * the DOM; otherwise walks the closed project folds until the target appears.
   * Membership/assertions remain the caller's responsibility.
   */
  async function revealPlan(selector: string) {
    await wait(`d.querySelector(${javascriptLiteral(selector)})||d.querySelector('[data-testid="board-finished-toggle"]')`, 'plan rows or Finished controls loaded');
    if (await guest<boolean>(`return ${visible(selector)}`)) return;
    const projects = await guest<string[]>(`const row=d.querySelector(${javascriptLiteral(selector)}),fold=row?.closest('[data-testid="board-finished"]');return fold?[fold.dataset.project]:[...d.querySelectorAll('[data-testid="board-finished-toggle"][aria-expanded="false"]')].map(n=>n.dataset.project)`);
    for (const project of projects) {
      const toggle = `[data-testid="board-finished-toggle"][data-project=${JSON.stringify(project)}]`;
      await click(toggle);
      await wait(`d.querySelector(${javascriptLiteral(toggle)})?.getAttribute('aria-expanded')==='true'`, 'Finished open through its control');
      if (await guest<boolean>(`return ${visible(selector)}`)) return;
    }
    await wait(visible(selector), 'target plan reachable after Finished expansion');
  }
  /** A narrow board hides the desktop rows and offers the same plans in a chooser. */
  async function selectPlan(selector: string) {
    const chooser = '.ap-board-picker .oc-sdk-trigger';
    await wait(`d.querySelector(${javascriptLiteral(selector)})||d.querySelector('[data-testid="board-finished-toggle"]')`, 'board plan selection available');
    if (!await guest<boolean>(`return ${visible(chooser)}`)) {
      await revealPlan(selector);
      await click(selector);
      return;
    }
    if (!q.key) throw Error('Narrow plan chooser requires native keys');
    const title = await guest<string>(`return d.querySelector(${javascriptLiteral(selector)})?.querySelector('.oc-sdk-row-title')?.textContent??''`);
    if (!title) throw Error(`No plan title for ${selector}`);
    await click(chooser);
    const option = '.oc-sdk-popup [role="option"]';
    await wait(visible(option), 'board chooser options visible');
    const indices = await guest<number[]>(`return [...d.querySelectorAll('${option}')].flatMap((n,i)=>n.querySelector('.oc-sdk-option-label')?.textContent===${javascriptLiteral(title)}?[i]:[])`);
    if (indices.length !== 1) throw Error(`Expected one board chooser option for ${selector}`);
    await q.key('Home');
    if (indices[0]) await q.key('ArrowDown', indices[0]);
    await q.key('Enter');
    await wait(`!${visible(option)}`, 'board chooser closed');
  }
  return { openFilters, closeFilters, revealPlan, selectPlan };
}
