/** Focused primitive/component behavior in a real browser with production guest CSS. */
export async function primitiveQa(q: {
  guest: <T = any>(surface: string, code: string) => Promise<T>;
  evaluate: <T = any>(code: string) => Promise<T>;
  wait: (surface: string, condition: string, what?: string) => Promise<unknown>;
  click: (surface: string, selector: string) => Promise<void>;
  key: (key: string, times?: number, modifiers?: number) => Promise<void>;
  check: (id: string, pass: boolean) => void;
  c: { send: (method: string, params?: object) => Promise<any> };
  show: (surfaces: string[], width: number) => Promise<void>;
  shot: (name: string, selector?: string, pad?: number, height?: number, surface?: string) => Promise<void>;
  /** Host theme switch; when given, the menu and overlay checks run in light and dark. */
  theme?: (mode: 'light' | 'dark') => Promise<void>;
}) {
  const { guest, evaluate, wait, click, key, check, c } = q;
  const g = <T = any>(code: string) => guest<T>('page', code);
  const info = '[data-testid="info-trigger"]';
  const open = `d.querySelector('${info}').getAttribute('aria-expanded')==='true'`;
  const closed = `d.querySelector('${info}').getAttribute('aria-expanded')==='false'&&d.querySelector('[data-testid="info-content"]').hidden`;
  // Host tokens are inline custom properties on the guest's root (not enumerable from computed
  // style). Snapshot light, then dark, before the page frame is navigated; dark stays the default.
  const readTokens = `Object.fromEntries([...frame('page').contentDocument.documentElement.style].filter(k=>k.startsWith('--oc-')).map(k=>[k,frame('page').contentDocument.documentElement.style.getPropertyValue(k)]))`;
  await evaluate('qa.tokensByMode={};true');
  if (q.theme) for (const mode of ['light', 'dark'] as const) { await q.theme(mode); await evaluate(`qa.tokensByMode.${mode}=${readTokens};true`); }
  await evaluate(`qa.primitiveTokens=${readTokens};frame('page').src='/primitives.html';true`);
  await wait('page', '!!w.primitiveFixture', 'supplement mounted');
  await g(`for(const [k,v] of Object.entries(parent.qa.primitiveTokens))d.documentElement.style.setProperty(k,v);return true`);
  const ax = async () => {
    const tree = await c.send('Page.getFrameTree');
    const frameId = tree.frameTree.childFrames.find((f: any) => f.frame.url.endsWith('/primitives.html')).frame.id;
    return (await c.send('Accessibility.getFullAXTree', { frameId })).nodes;
  };
  check('primitive:zero-chip-null', await g('return w.primitiveFixture.zeroChip'));
  check('primitive:zero-bar-null', await g('return w.primitiveFixture.zeroBar'));
  check('primitive:info-describedby', await g(`const b=d.querySelector('${info}');return b.getAttribute('aria-describedby')===d.querySelector('[data-testid="info-content"]').id&&b.getAttribute('aria-controls')===b.getAttribute('aria-describedby')`));
  check('primitive:info-closed-AX', !(await ax()).some((n: any) => !n.ignored && n.role?.value === 'link' && n.name?.value === 'Read fixture explanation'));
  await click('page', info); await wait('page', open);
  check('primitive:info-click-keeps-trigger-focus', await g(`return d.activeElement===d.querySelector('${info}')`));
  check('primitive:info-open-AX', (await ax()).some((n: any) => !n.ignored && n.role?.value === 'link' && n.name?.value === 'Read fixture explanation'));
  await key('Tab');
  check('primitive:info-tab-content', await g(`return d.activeElement.textContent==='Read fixture explanation'`));
  await key('Escape'); await wait('page', closed);
  check('primitive:info-escape-focus-no-reopen', await g(`return d.activeElement===d.querySelector('${info}')`));
  await click('page', '#outside'); await key('Tab'); await wait('page', open);
  check('primitive:info-focus-opens', await g(`return d.activeElement===d.querySelector('${info}')`));
  check('primitive:info-visible-keyboard-focus', await g(`return getComputedStyle(d.querySelector('${info}')).outlineStyle!=='none'`));
  await click('page', '#outside'); await wait('page', closed);
  check('primitive:info-outside-dismisses', true);
  // Keyboard entry demonstrates information is available without hover or a pointer.
  await key('Tab'); await wait('page', open); await key('Escape');
  await key('Tab'); await key(' ');
  check('primitive:chip-space-toggle-once', await g(`return w.primitiveFixture.toggles===1&&d.activeElement.getAttribute('aria-pressed')==='true'`));
  await key('Enter');
  check('primitive:chip-enter-toggle-once', await g(`return w.primitiveFixture.toggles===2&&d.activeElement.getAttribute('aria-pressed')==='false'`));
  check('primitive:chip-informational-not-interactive', await g(`const n=[...d.querySelectorAll('[data-testid="state-chip"]')].find(n=>n.dataset.state==='done');return n.tagName==='SPAN'&&!n.hasAttribute('tabindex')&&!n.hasAttribute('aria-pressed')`));
  check('primitive:chip-AX-name-state', (await ax()).some((n: any) => !n.ignored && n.role?.value === 'button' && n.name?.value === '1 Needs you' && n.properties?.some((p: any) => p.name === 'pressed' && p.value.value === 'false')));
  check('primitive:marks-named', await g(`return [...d.querySelectorAll('#marks [data-testid="status-mark"]')].every(n=>n.getAttribute('role')==='img'&&n.getAttribute('aria-label')&&(n.dataset.status!=='working'||n.getAttribute('aria-label')==='In progress'))`));
  check('primitive:decorative-mark-icon', await g(`return d.querySelector('.decorative').getAttribute('aria-hidden')==='true'&&d.querySelector('[data-icon="close"]').getAttribute('aria-hidden')==='true'&&[...d.querySelectorAll('svg')].every(n=>n.getAttribute('aria-hidden')==='true'&&n.getAttribute('focusable')==='false')`));
  check('primitive:bar-labelled-segments-hidden', await g(`const b=d.querySelector('[data-testid="progress-bar"]');return b.getAttribute('role')==='img'&&b.getAttribute('aria-label').includes('3 of 8')&&[...b.children].every(n=>n.getAttribute('aria-hidden')==='true'&&n.dataset.status&&!n.style.width.includes('NaN'))`));
  await click('page', '[data-testid="plan-actions"] button');
  await wait('page', `d.querySelector('[role="menu"]')`);
  await key('Home'); await key('ArrowDown'); await key('ArrowUp'); await key('ArrowDown'); await key('Enter');
  check('primitive:menu-arrow-enter-select', await g(`return w.primitiveFixture.selected==='document'`));
  check('primitive:menu-select-focus-return', await g(`return !!d.activeElement.closest('[data-testid="plan-actions"]')&&!d.querySelector('[role="menu"]')`));
  await key('Enter'); await wait('page', `d.querySelector('[role="menu"]')`); await key('Escape');
  check('primitive:menu-escape-focus-return', await g(`return !!d.activeElement.closest('[data-testid="plan-actions"]')&&!d.querySelector('[role="menu"]')`));
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  check('primitive:forced-colors-distinct-visible-marks', await g(`const m=[...d.querySelectorAll('#marks .ap-mark')];return matchMedia('(forced-colors: active)').matches&&m.every(n=>n.getBoundingClientRect().width>0&&getComputedStyle(n).visibility==='visible')&&new Set(m.map(n=>n.querySelector('svg').innerHTML)).size===7`));
  check('primitive:forced-colors-foreground-cut-contrast', await g(`const mark=d.querySelector('#marks [data-status="done"]');return getComputedStyle(mark).color!==getComputedStyle(mark.querySelector('.ap-mark-cut')).stroke`));
  await q.shot('primitives-forced-colors', '#root', 0, 1500, 'page');
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  for (const width of [360, 280, 550, 275]) {
    await q.show(['page'], width);
    await click('page', '#outside'); await key('Tab'); await wait('page', open);
    check(`primitive:reflow-${width}:no-overflow`, await g(`return d.documentElement.scrollWidth<=w.innerWidth+1`));
    await key('Tab'); await key('Escape');
    check(`primitive:reflow-${width}:escape-return`, await g(`return d.activeElement===d.querySelector('${info}')`));
  }
  await q.shot('primitives-reflow-275', '#root', 0, 1500, 'page');
  await q.show(['page'], 1100);
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] });
  check('primitive:normal-motion-bar-static', await g(`return [...d.querySelectorAll('[data-testid="progress-bar"] i')].every(n=>getComputedStyle(n).transitionDuration==='0s'&&getComputedStyle(n).animationName==='none')`));
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] });
  // Restored-open disclosure (built with open:true before its root is attached, as a repaint does),
  // at the right edge of a narrow frame: once attached it is positioned inside the frame; a remount
  // does the same; retiring it leaves no document listener and moves no focus.
  const listeners = () => g<number>('return w.primitiveFixture.listeners');
  const edgePlaced = `(()=>{const c=d.querySelectorAll('[data-edge] [data-testid="info-content"]');if(c.length!==1||c[0].hidden)return false;const r=c[0].getBoundingClientRect(),vw=d.documentElement.clientWidth;return c[0].style.getPropertyValue('--ap-info-shift')!==''&&r.left>=0&&r.right<=vw-8+1&&d.documentElement.scrollWidth<=w.innerWidth+1})()`;
  const baseline = await listeners();
  await q.show(['page'], 280);
  await g('w.__edgeFocus=d.activeElement;w.primitiveFixture.restoreEdge();return true');
  await wait('page', edgePlaced, 'restored-open right-edge disclosure positioned inside the frame');
  check('primitive:info-restored-open-positioned', await g(`return ${edgePlaced}&&d.querySelector('[data-edge] [data-testid="info-trigger"]').getAttribute('aria-expanded')==='true'`));
  await g('w.primitiveFixture.restoreEdge();return true');
  await wait('page', edgePlaced, 'remounted restored-open disclosure positioned inside the frame');
  check('primitive:info-remount-positioned', await g(`return ${edgePlaced}`));
  check('primitive:info-restored-open-no-focus-theft', await g('return d.activeElement===w.__edgeFocus'));
  // The frame narrows while the explanation stays open: it is re-placed inside the new frame.
  await g('w.primitiveFixture.clearEdge();return true');
  await q.show(['page'], 1100);
  await g('w.primitiveFixture.restoreEdge();return true');
  await wait('page', edgePlaced, 'wide open edge disclosure placed');
  // Narrow enough that the content's own width shrinks too, so the wide frame's shift no longer fits.
  await q.show(['page'], 200);
  await wait('page', edgePlaced, 'open disclosure re-placed after the frame narrowed');
  check('primitive:info-open-replaced-on-resize', await g(`return ${edgePlaced}`));
  await g('w.primitiveFixture.clearEdge();return true');
  check('primitive:info-restored-retired-no-listener', (await listeners()) === baseline);
  await q.show(['page'], 1100);
  // Menu retired while OPEN (a repaint replacing it): no orphan popup, no leaked listener, no
  // focus moved to the replacement; the replacement still works.
  const menuBase = await listeners();
  await click('page', '[data-testid="plan-actions"] button');
  await wait('page', `d.querySelector('[role="menu"]')`);
  check('primitive:menu-open-listeners-observed', (await listeners()) > menuBase);
  await g('w.primitiveFixture.remountMenu();return true');
  check('primitive:menu-retired-open-no-orphan', await g(`return !d.querySelector('[role="menu"],.oc-sdk-popup')&&d.querySelectorAll('[data-testid="plan-actions"]').length===1`));
  check('primitive:menu-retired-open-no-listener', (await listeners()) === menuBase);
  check('primitive:menu-retired-open-no-focus-theft', await g(`const t=d.querySelector('[data-testid="plan-actions"] button');return !d.activeElement?.closest?.('[data-testid="plan-actions"]')&&t.getAttribute('aria-expanded')!=='true'`));
  await click('page', '[data-testid="plan-actions"] button');
  await wait('page', `d.querySelector('[role="menu"]')`); await key('Escape');
  check('primitive:menu-remounted-works', await g(`return !d.querySelector('[role="menu"]')&&!!d.activeElement.closest('[data-testid="plan-actions"]')&&w.primitiveFixture.listeners===${menuBase}`));
  await click('page', info); await wait('page', open);
  await g('w.primitiveFixture.dispose();return true'); await wait('page', closed);
  await click('page', '#outside'); await key('Tab');
  check('primitive:disposed-info-stays-closed', await g(`return ${closed}`));
  await g('w.primitiveFixture.retire();return true');
  check('primitive:retirement-no-orphan-popup', await g(`return !d.querySelector('[data-testid="info-content"],[role="menu"]')`));
  const paintBaseline = await listeners();
  await g(`w.primitiveFixture.repaintInfo();d.querySelector('#painted-info [data-testid="info-trigger"]').focus();return true`);
  await key('Tab'); await key('Tab', 1, 8);
  await wait('page', `d.querySelector('#painted-info [aria-expanded="true"]')`, 'keyboard-open painted explanation');
  for (let n = 0; n < 5; n++) await g('w.primitiveFixture.repaintInfo();return true');
  check('primitive:painted-info-open-state-restored', await g(`return !!d.querySelector('#painted-info [aria-expanded="true"]')`));
  check('primitive:painted-info-listeners-bounded', (await listeners()) === paintBaseline + 2);
  await g('return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))');
  await c.send('HeapProfiler.collectGarbage');
  check('primitive:painted-info-removed-content-collected', await g('return w.primitiveFixture.retainedContent===0'));
  await g('w.primitiveFixture.retirePaintedInfo();w.dispatchEvent(new w.Event("resize"));return true');
  check('primitive:painted-info-retired-listeners-baseline', (await listeners()) === paintBaseline);
  await g('w.primitiveFixture.mountLazyRows();return true');
  const row = '[data-testid="item-toggle-A"]';
  const rowBaseline = await listeners();
  for (let n = 0; n < 6; n++) {
    await g(`d.querySelector('${row} > summary').focus();return true`); await key('Enter');
    await wait('page', `d.querySelectorAll('${row} [data-testid="info-content"]').length===2`, 'one current row worth of lazy explanations');
    if (n === 3) {
      await key('Tab');
      await wait('page', `d.querySelector('${row} [data-testid="info-trigger"][aria-expanded="true"]')`, 'keyboard-open explanation in lazy facts');
      check('primitive:lazy-info-adds-only-current-listeners', (await listeners()) === rowBaseline + 2);
    }
    await g(`d.querySelector('${row}').open=false;return true`);
    await wait('page', `!d.querySelector('${row} [data-testid="info-content"]')`, 'collapsed facts removed in place');
    check(`primitive:lazy-collapse-${n}:listeners-baseline`, (await listeners()) === rowBaseline);
  }
  await g(`d.querySelector('${row} > summary').focus();return true`); await key('Enter');
  await wait('page', `d.querySelector('${row} [data-testid="info-trigger"]')`, 'fresh facts recreated');
  check('primitive:lazy-reopen-has-only-current-explanations', await g(`return d.querySelectorAll('${row} [data-testid="info-content"]').length===2`));
  await key('Tab');
  await wait('page', `d.querySelector('${row} [data-testid="info-trigger"][aria-expanded="true"]')`, 'recreated explanation opens on keyboard focus');
  await key('Escape');
  check('primitive:lazy-recreated-info-escape-closes', await g(`return d.activeElement.matches('${row} [data-testid="info-trigger"]')&&d.activeElement.getAttribute('aria-expanded')==='false'`) && (await listeners()) === rowBaseline);
  await g('w.primitiveFixture.retirePaintedInfo();return true');
  await overlayQa(q, ax, listeners);
}

type Q = Parameters<typeof primitiveQa>[0];

/**
 * Nested menus, trailing values, caller-supplied identity, and the painted dialog and sheet with
 * their frame-level owner, driven with real keyboard and pointer input. The fixture repaints its
 * whole root like the frame does; `frameRestore` adds the frame's own focus restoration.
 */
async function overlayQa(q: Q, ax: () => Promise<any[]>, listeners: () => Promise<number>) {
  const { guest, evaluate, wait, click, key, check, c } = q;
  const g = <T = any>(code: string) => guest<T>('page', code);
  const fx = 'w.primitiveFixture.overlays';
  const T = (id: string) => `[data-testid="${id}"]`;
  const active = () => g<string>(`const a=d.activeElement;return a?.dataset?.testid??a?.tagName??null`);
  const frames = () => g('return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(r)))');
  const menuOpen = (name: string) => `d.querySelector('${T(`${name}-popup`)}')?.hidden===false`;
  const label = (name: string) => g<string>(`return d.querySelector('${T(`${name}-popup`)}').getAttribute('aria-label')`);
  const rowsOf = (name: string) => g<string[]>(`return [...d.querySelector('${T(`${name}-popup`)}').querySelectorAll('[role^="menuitem"]')].map(r=>r.dataset.menuId)`);
  const text = (id: string) => g<string>(`return d.querySelector('${T(id)}')?.textContent??null`);
  const open = (id: string) => g<boolean>(`return !!d.querySelector('${T(id)}')`);
  const base = await listeners();
  const pause = (ms: number) => evaluate(`new Promise(r=>setTimeout(r,${ms}))`);
  const applyTokens = async (mode: 'light' | 'dark') => {
    await g(`const t=parent.qa.tokensByMode[${JSON.stringify(mode)}];for(const [k,v] of Object.entries(t))d.documentElement.style.setProperty(k,v);d.documentElement.style.colorScheme=${JSON.stringify(mode)};d.body.style.background='var(--oc-bg)';d.body.style.color='var(--oc-fg)';return true`);
  };
  /** Opens More and walks to the open Tools list: Settings, then Tools. */
  const toTools = async () => {
    await click('page', T('more-trigger')); await wait('page', menuOpen('more'));
    for (const k of ['s', 'e', 't']) await key(k);
    await key('ArrowRight'); await key('ArrowDown', 3); await key('ArrowRight');
  };
  const modes = q.theme ? (['dark', 'light'] as const) : (['dark'] as const);
  check('overlay:themes-differ', !q.theme || await g(`const t=parent.qa.tokensByMode;return t.light['--oc-bg']!==t.dark['--oc-bg']`));
  for (const mode of modes) {
    const id = (s: string) => `overlay:${mode}:${s}`;
    if (q.theme) await applyTokens(mode);
    await q.show(['page'], 1100);
    await g(`${fx}.unmount();return true`);
    await g(`${fx}.mount();return true`);
    await wait('page', `!!d.querySelector('${T('more-trigger')}')`, 'overlay fixture painted');

    // Menu: identity, trailing values, nesting, return to parent.
    await click('page', T('more-trigger')); await wait('page', menuOpen('more'));
    check(id('menu-legacy-ids'), await g(`return ['more-menu','more-trigger','more-popup','more-copy','more-sessions','quiet-plan-filter','more-settings','more-finish-cancelled'].every(i=>!!d.querySelector('[data-testid="'+i+'"]'))`));
    check(id('menu-trailing-value'), await g(`const r=d.querySelector('${T('more-sessions')}');return r.querySelector('.ap-more-label').textContent==='Sessions'&&r.querySelector('.ap-more-value').textContent==='3'&&getComputedStyle(r.querySelector('.ap-more-value')).display!=='none'`));
    check(id('menu-checked-with-value'), await g(`const r=d.querySelector('${T('quiet-plan-filter')}');return r.getAttribute('role')==='menuitemcheckbox'&&r.getAttribute('aria-checked')==='true'&&r.querySelector('.ap-more-value').textContent==='On'`));
    // A checked row that also has a value is a flex row now: its "✓ " must sit as close to the label as in a plain checked row.
    check(id('menu-checked-value-row-keeps-check-gap'), await g(`const off=id=>{const r=d.querySelector('[data-testid="'+id+'"]'),el=r.querySelector('.ap-more-label');let left;if(el)left=el.getBoundingClientRect().left;else{const tn=[...r.childNodes].find(n=>n.nodeType===3),range=d.createRange();range.selectNodeContents(tn);left=range.getBoundingClientRect().left}return left-r.getBoundingClientRect().left};return Math.abs(off('quiet-plan-filter')-off('show-closed'))<=1.5`));
    check(id('menu-value-in-accessible-name'), (await ax()).some((n: any) => !n.ignored && n.role?.value === 'menuitem' && /^Sessions\s+3$/.test(n.name?.value ?? '')));
    // A row's description is its tooltip and accessible description through one hidden node; it never changes the name.
    check(id('menu-row-without-description'), await g(`const r=d.querySelector('${T('quiet-plan-filter')}');return !r.hasAttribute('title')&&!r.hasAttribute('aria-describedby')&&!d.querySelector('${T('quiet-plan-filter-description')}')`));
    await g(`${fx}.describe('Hides plans with no report for 7 days');return true`);
    check(id('menu-row-description'), await g(`const r=d.querySelector('${T('quiet-plan-filter')}'),n=d.querySelector('${T('quiet-plan-filter-description')}');return !!n&&n.hidden&&n.textContent==='Hides plans with no report for 7 days'&&r.getAttribute('aria-describedby')===n.id&&r.title===n.textContent&&r.getAttribute('aria-checked')==='true'`));
    check(id('menu-row-description-not-in-name'), (await ax()).some((n: any) => !n.ignored && n.role?.value === 'menuitemcheckbox' && /^(\u2713\s+)?Hide quiet plans On$/.test(n.name?.value ?? '') && n.description?.value === 'Hides plans with no report for 7 days'));
    await g(`${fx}.describe('Changed text');return true`);
    check(id('menu-row-description-reuses-node'), await g(`const n=d.querySelectorAll('${T('quiet-plan-filter-description')}');return n.length===1&&n[0].textContent==='Changed text'`));
    await g(`${fx}.describe(undefined);return true`);
    check(id('menu-row-description-removed'), await g(`const r=d.querySelector('${T('quiet-plan-filter')}');return !r.hasAttribute('title')&&!r.hasAttribute('aria-describedby')&&!d.querySelector('${T('quiet-plan-filter-description')}')`));
    await q.shot(`overlay-${mode}-menu`, '#overlay-host', 8, 400, 'page');
    for (const k of ['s', 'e', 't']) await key(k);
    check(id('menu-typeahead-label'), (await active()) === 'more-settings');
    await key('ArrowRight');
    check(id('menu-drill-in-label-and-back'), (await label('more')) === 'Settings' && (await active()) === 'more-settings-back' && (await text('more-settings-back')) === '‹ More');
    check(id('menu-drill-in-rows'), JSON.stringify(await rowsOf('more')) === JSON.stringify(['settings-back', 'language', 'setup', 'tools']));
    check(id('menu-drill-row-affordance'), await g(`const l=d.querySelector('${T('more-language')}'),t=d.querySelector('${T('more-tools')}');return l.getAttribute('aria-haspopup')==='menu'&&t.getAttribute('aria-haspopup')==='menu'&&t.hasAttribute('data-drill')&&getComputedStyle(t,'::after').content.includes('›')`));
    check(id('menu-every-drill-row-is-marked-with-one-cue'), await g(`const l=d.querySelector('${T('more-language')}'),t=d.querySelector('${T('more-tools')}');return l.getAttribute('data-drill')==='language'&&t.getAttribute('data-drill')===''&&getComputedStyle(l,'::after').content==='none'&&getComputedStyle(t,'::after').content.includes('›')&&l.textContent.endsWith('›')`));
    await key('ArrowDown'); await key('ArrowRight');
    check(id('menu-language-inside-settings'), (await label('more')) === 'Language' && (await active()) === 'more-language-back' && (await text('more-language-back')) === '‹ Settings' && await open('more-language-auto'));
    await key('ArrowLeft');
    check(id('menu-back-focuses-opening-row'), (await label('more')) === 'Settings' && (await active()) === 'more-language');
    await key('ArrowLeft');
    check(id('menu-back-to-root'), (await label('more')) === 'More' && (await active()) === 'more-settings');
    await key('ArrowRight'); await key('ArrowDown', 3); await key('ArrowRight');
    check(id('menu-third-level'), (await label('more')) === 'Tools' && (await active()) === 'more-tools-back' && (await text('more-tools-back')) === '‹ Settings');
    await q.shot(`overlay-${mode}-menu-nested`, '#overlay-host', 8, 420, 'page');
    await key('ArrowDown'); await key('Enter');
    check(id('menu-leaf-selects-and-returns-focus'), (await g<string[]>(`return ${fx}.picked`)).includes('tools-a') && (await active()) === 'more-trigger' && await g(`return ${menuOpen('more')}`) === false);
    await toTools();
    await g(`${fx}.dropTools('leaf');return true`);
    check(id('menu-refresh-focuses-the-row-that-opened-the-lost-list'), (await label('more')) === 'Settings' && !(await open('more-tools-a')) && (await active()) === 'more-tools');
    await key('Escape');
    await g(`${fx}.unmount();${fx}.mount();return true`);
    await toTools();
    await g(`${fx}.dropTools('gone');return true`);
    check(id('menu-refresh-falls-back-to-surviving-list'), (await label('more')) === 'Settings' && !(await open('more-tools')) && !(await open('more-tools-a')));
    await key('Escape');
    check(id('menu-escape-from-nested-closes-and-returns'), (await active()) === 'more-trigger' && await g(`return ${menuOpen('more')}`) === false);

    // One popup across instances; a second instance has its own IDs and text trigger.
    await g(`${fx}.unmount();${fx}.mount();return true`);
    await click('page', T('more-trigger')); await wait('page', menuOpen('more'));
    await g(`d.querySelector('${T('plans-trigger')}').click();return true`);
    check(id('menu-one-popup-across-instances'), await g(`return ${menuOpen('plans')}&&!(${menuOpen('more')})&&d.querySelectorAll('[role="menu"]:not([hidden])').length===1&&d.querySelector('${T('more-trigger')}').getAttribute('aria-expanded')==='false'`));
    check(id('menu-second-instance-ids'), await g(`return ['plans-menu','plans-trigger','plans-popup','plans-select','plans-insights'].every(i=>!!d.querySelector('[data-testid="'+i+'"]'))&&d.querySelector('${T('plans-trigger')}').getAttribute('aria-label')==='Plans menu'&&d.querySelector('${T('plans-trigger')}').textContent==='Plans'`));
    await key('Escape');
    check(id('menu-second-instance-escape-returns'), (await active()) === 'plans-trigger');
    // Options re-applied on a repaint (a language change): visible text, name and alignment follow.
    await g(`${fx}.retextPlans('Планы');return true`);
    check(id('menu-setoptions-updates-trigger-text-and-alignment'), await g(`const t=d.querySelector('${T('plans-trigger')}');return t.textContent==='Планы'&&t.getAttribute('aria-label')==='Планы menu'&&!d.querySelector('${T('plans-popup')}').hasAttribute('data-align')&&!!t.querySelector('svg')`));
    await g(`${fx}.retextPlans('Plans','start');return true`);
    check(id('menu-setoptions-restores-text-and-alignment'), await g(`const t=d.querySelector('${T('plans-trigger')}');return t.textContent==='Plans'&&d.querySelector('${T('plans-popup')}').dataset.align==='start'`));
    // A paint that throws part-way must not leave the menu thinking every focus move is its own.
    await click('page', T('more-trigger')); await wait('page', menuOpen('more'));
    await g(`${fx}.breakRefresh();d.querySelector('${T('fx-unrelated')}').focus();return true`);
    check(id('menu-failed-paint-does-not-pin-it-open'), await g(`return !(${menuOpen('more')})`));

    // Dialog: explicit-open focus, non-modal, repaint keeps scroll and focus, Escape and Close return.
    await g(`${fx}.unmount();${fx}.mount();return true`);
    await click('page', T('more-trigger')); await wait('page', menuOpen('more')); await key('Enter');
    await wait('page', `!!d.querySelector('${T('summary')}')`, 'summary dialog');
    check(id('dialog-explicit-open-focus-heading'), (await active()) === 'summary-heading');
    check(id('dialog-labelled-non-modal'), await g(`const n=d.querySelector('${T('summary')}');return n.getAttribute('role')==='dialog'&&!n.hasAttribute('aria-modal')&&d.getElementById(n.getAttribute('aria-labelledby')).textContent==='Progress update'&&n.querySelector('h2')!==null`));
    check(id('dialog-AX-name'), (await ax()).some((n: any) => !n.ignored && n.role?.value === 'dialog' && n.name?.value === 'Progress update'));
    check(id('dialog-menu-closed-on-select'), await g(`return !(${menuOpen('more')})`));
    await g(`d.querySelector('${T('fx-unrelated')}').focus();return true`);
    check(id('dialog-non-modal-page-operable'), (await active()) === 'fx-unrelated' && await open('summary'));
    // Without the frame's restoration a repaint drops focus to the body; the owner must not pull it into the dialog.
    await g(`${fx}.repaint();return true`);
    check(id('dialog-repaint-never-moves-focus-into-it'), await g(`return !d.querySelector('${T('summary')}').contains(d.activeElement)`) && await open('summary'));
    await g(`${fx}.setFrameRestore(true);d.querySelector('${T('fx-unrelated')}').focus();${fx}.repaint();${fx}.setFrameRestore(false);return true`);
    check(id('dialog-repaint-keeps-focus-the-frame-restored'), (await active()) === 'fx-unrelated' && await open('summary') && (await g<number>(`return ${fx}.paints`)) > 2);
    check(id('dialog-body-scrolls'), await g(`const b=d.querySelector('${T('summary-body')}');return b.scrollHeight>b.clientHeight+40&&getComputedStyle(b).overflowY==='auto'`));
    await g(`d.querySelector('${T('summary-copy')}').focus();return true`);
    const scrolled = await g<number>(`const b=d.querySelector('${T('summary-body')}');b.scrollTop=Math.max(40,b.scrollTop-60);return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(b.scrollTop))))`);
    check(id('dialog-scrolled-for-real'), scrolled > 20);
    for (const restore of [false, true]) {
      await g(`${fx}.setFrameRestore(${restore});return true`);
      for (let n = 0; n < 3; n++) await g(`${fx}.repaint();return true`);
      check(id(`dialog-repaint-keeps-scroll-and-focus${restore ? '-with-frame-restore' : ''}`), (await active()) === 'summary-copy' && Math.abs((await g<number>(`return d.querySelector('${T('summary-body')}').scrollTop`)) - scrolled) <= 1 && await open('summary'));
    }
    await g(`${fx}.setFrameRestore(false);return true`);
    await q.shot(`overlay-${mode}-dialog`, '#overlay-host', 8, 700, 'page');
    await key('Escape');
    check(id('dialog-escape-returns-to-trigger'), !(await open('summary')) && (await active()) === 'more-trigger');
    await click('page', T('more-trigger')); await wait('page', menuOpen('more')); await key('Enter');
    await wait('page', `!!d.querySelector('${T('summary')}')`);
    await g(`d.querySelector('${T('summary-field')}').focus();return true`); await key('Escape');
    check(id('dialog-handled-escape-keeps-it-open'), await open('summary') && (await active()) === 'summary-field');
    await g(`d.querySelector('${T('summary-close')}').focus();return true`); await key('Enter');
    check(id('dialog-close-returns-to-trigger'), !(await open('summary')) && (await active()) === 'more-trigger');
    // A late close of a non-modal dialog never takes focus from a field the reader clicked into.
    await click('page', T('more-trigger')); await wait('page', menuOpen('more')); await key('Enter');
    await wait('page', `!!d.querySelector('${T('summary')}')`);
    await g(`${fx}.setFrameRestore(true);d.querySelector('${T('fx-unrelated')}').focus();${fx}.closeLate();${fx}.setFrameRestore(false);return true`);
    check(id('dialog-late-close-keeps-focus-in-background-field'), !(await open('summary')) && (await active()) === 'fx-unrelated');
    // An opener that is not painted: focus goes to the owner's fallback, not to the start of the document.
    await g(`${fx}.openOrphan();return true`);
    await wait('page', `!!d.querySelector('${T('summary')}')`);
    check(id('dialog-opener-missing-heading-focus'), (await active()) === 'summary-heading');
    await key('Escape');
    check(id('dialog-opener-missing-falls-back'), !(await open('summary')) && (await active()) === 'fx-unrelated');
    // Painting an open overlay as the wrong kind says so in the console instead of vanishing.
    await click('page', T('more-trigger')); await wait('page', menuOpen('more')); await key('Enter');
    await wait('page', `!!d.querySelector('${T('summary')}')`);
    const mismatch = await g<{ seen: string[]; drawn: boolean }>(`return ${fx}.kindMismatch()`);
    check(id('overlay-kind-mismatch-is-reported'), !mismatch.drawn && mismatch.seen.length === 1 && /summary/.test(mismatch.seen[0]!));
    await key('Escape');

    // Change of reading while open: closes, moves no focus, and a late reply cannot reopen it.
    await g(`${fx}.holdReply();return true`);
    await wait('page', `!!d.querySelector('${T('summary')}')`);
    await g(`d.querySelector('${T('fx-unrelated')}').focus();${fx}.setFrameRestore(true);${fx}.setReading('plan-b');${fx}.setFrameRestore(false);return true`);
    check(id('dialog-reading-change-closes'), !(await open('summary')) && (await text('fx-reading')) === 'plan-b' && (await active()) === 'fx-unrelated');
    await g(`${fx}.releaseReply();${fx}.repaint();return true`);
    check(id('dialog-late-reply-cannot-reopen'), (await g<string[]>(`return ${fx}.late`)).at(-1) === 'dead' && !(await open('summary')));
    await g(`${fx}.setReading('plan-a');return true`);

    // Sheet: entry state, explicit-open focus, one at a time, keep across repaint, entry toggles.
    check(id('sheet-entry-collapsed'), await g(`const e=d.querySelector('${T('fx-sheet-entry')}');return e.getAttribute('aria-expanded')==='false'&&!e.hasAttribute('aria-haspopup')&&e.getAttribute('aria-controls')==='ap-overlay-sheet'`));
    await g(`${fx}.holdReply();return true`);
    await wait('page', `!!d.querySelector('${T('summary')}')`);
    await click('page', T('fx-sheet-entry')); await wait('page', `!!d.querySelector('${T('sheet')}')`, 'sheet');
    check(id('sheet-replaces-dialog-and-focuses-heading'), !(await open('summary')) && (await active()) === 'sheet-heading');
    check(id('sheet-region-named-and-controlled'), (await ax()).some((n: any) => !n.ignored && n.role?.value === 'region' && n.name?.value === 'Needs you') && await g(`const e=d.querySelector('${T('fx-sheet-entry')}'),s=d.querySelector('${T('sheet')}');return e.getAttribute('aria-expanded')==='true'&&s.id===e.getAttribute('aria-controls')&&s.getAttribute('role')==='region'`));
    await g(`d.querySelector('${T('fx-row-30')}').focus();return true`);
    const sheetScroll = await g<number>(`const b=d.querySelector('${T('sheet-body')}');b.scrollTop=Math.max(30,b.scrollTop-40);return new Promise(r=>w.requestAnimationFrame(()=>w.requestAnimationFrame(()=>r(b.scrollTop))))`);
    check(id('sheet-scrolled-for-real'), sheetScroll > 20);
    for (let n = 0; n < 3; n++) await g(`${fx}.repaint();return true`);
    check(id('sheet-repaint-keeps-scroll-and-focus'), (await active()) === 'fx-row-30' && Math.abs((await g<number>(`return d.querySelector('${T('sheet-body')}').scrollTop`)) - sheetScroll) <= 1 && await open('sheet'));
    await q.shot(`overlay-${mode}-sheet`, '#overlay-host', 8, 600, 'page');
    await key('Escape');
    check(id('sheet-escape-returns-to-entry'), !(await open('sheet')) && (await active()) === 'fx-sheet-entry' && await g(`return d.querySelector('${T('fx-sheet-entry')}').getAttribute('aria-expanded')==='false'`));
    await key('Enter'); await wait('page', `!!d.querySelector('${T('sheet')}')`);
    // Focus is already on the entry, outside the sheet: the owner keeps it on the entry across the repaint without the frame's help.
    await g(`d.querySelector('${T('fx-sheet-entry')}').focus();return true`); await key('Enter');
    check(id('sheet-entry-again-closes-with-focus-on-entry'), !(await open('sheet')) && (await active()) === 'fx-sheet-entry');
    await click('page', T('fx-sheet-entry')); await wait('page', `!!d.querySelector('${T('sheet')}')`);
    await g(`${fx}.setReading('plan-c');return true`);
    check(id('sheet-reading-change-closes'), !(await open('sheet')) && await g(`return d.querySelector('${T('fx-sheet-entry')}').getAttribute('aria-expanded')==='false'`));
    await g(`${fx}.setReading('plan-a');return true`);
  }

  // Coarse pointer: 44 CSS px rows and Close.
  await g(`d.documentElement.dataset.devicePointer='coarse';return true`);
  await click('page', T('more-trigger')); await wait('page', menuOpen('more'));
  check('overlay:coarse:menu-rows-44', await g(`const rows=[...d.querySelectorAll('${T('more-popup')} .ap-more-row')];return rows.length>=5&&rows.every(r=>r.getBoundingClientRect().height>=44-0.5)&&d.querySelector('${T('plans-trigger')}').getBoundingClientRect().height>=44-0.5`));
  await key('Escape');
  await g(`${fx}.holdReply();return true`); await wait('page', `!!d.querySelector('${T('summary')}')`);
  check('overlay:coarse:close-44', await g(`const r=d.querySelector('${T('summary-close')}').getBoundingClientRect();return r.height>=43.5&&r.width>=43.5`));
  await g(`delete d.documentElement.dataset.devicePointer;${fx}.setReading('plan-d');${fx}.setReading('plan-a');return true`);

  // Forced colours: edges and focus rings are system colours; nothing depends on fill alone.
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'active' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });
  await g(`${fx}.holdReply();return true`); await wait('page', `!!d.querySelector('${T('summary')}')`);
  await key('Tab');
  check('overlay:forced-colors:edge-and-focus-visible', await g(`const o=getComputedStyle(d.querySelector('${T('summary')}')),a=d.activeElement,s=getComputedStyle(a);return matchMedia('(forced-colors: active)').matches&&parseFloat(o.borderTopWidth)>=1&&o.borderTopStyle==='solid'&&a.dataset.testid==='summary-close'&&s.outlineStyle!=='none'&&parseFloat(s.outlineWidth)>=2`));
  await q.shot('overlay-forced-colors-dialog', '#overlay-host', 8, 700, 'page');
  await click('page', T('more-trigger')); await wait('page', menuOpen('more'));
  check('overlay:forced-colors:drill-and-value-rows-visible', await g(`return [...d.querySelectorAll('${T('more-popup')} .ap-more-row')].every(r=>r.getBoundingClientRect().width>0&&getComputedStyle(r).visibility==='visible')&&getComputedStyle(d.querySelector('${T('more-settings')}'),'::after').content.includes('›')`));
  await key('Escape');
  await c.send('Emulation.setEmulatedMedia', { features: [{ name: 'forced-colors', value: 'none' }, { name: 'prefers-reduced-motion', value: 'reduce' }] });

  // Narrow frame: nothing overflows horizontally with the dialog open or the menus open.
  for (const width of [320, 275]) {
    await q.show(['page'], width);
    await click('page', T('more-trigger')); await wait('page', menuOpen('more'));
    check(`overlay:${width}:menu-inside-frame`, await g(`const r=d.querySelector('${T('more-popup')}').getBoundingClientRect();return r.left>=-0.5&&r.right<=w.innerWidth+0.5&&d.documentElement.scrollWidth<=w.innerWidth+1`));
    await key('Escape');
    await click('page', T('plans-trigger')); await wait('page', menuOpen('plans'));
    check(`overlay:${width}:start-aligned-menu-inside-frame`, await g(`const r=d.querySelector('${T('plans-popup')}').getBoundingClientRect();return r.left>=-0.5&&r.right<=w.innerWidth+0.5&&d.documentElement.scrollWidth<=w.innerWidth+1`));
    await key('Escape');
    check(`overlay:${width}:dialog-no-overflow`, await g(`const r=d.querySelector('${T('summary')}').getBoundingClientRect();return r.left>=-0.5&&r.right<=w.innerWidth+0.5&&d.documentElement.scrollWidth<=w.innerWidth+1`));
  }
  await q.show(['page'], 1100);
  // Retiring leaves no document listener and no orphan overlay.
  await g(`${fx}.unmount();return true`);
  check('overlay:retired-no-listener-no-orphan', (await listeners()) === base && await g(`return !d.querySelector('[data-overlay],.ap-more-popup')`));
}
