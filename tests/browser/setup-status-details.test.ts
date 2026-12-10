// Setup's configured status details (slim-progress-surfaces 8.1), the guide link's one-shot host open,
// and the proof that the surfaces reusing the shared managed copy did not change.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import * as copy from '../../ui/shared/managed-copy.ts';
import {supportSummary} from '../../ui/shared/reporting-health.ts';
import {renderSetup, type Observation} from './setup-render-harness.ts';

const LOCALES = ['en', 'ru', 'zh-CN'] as const;
const GUIDE = 'https://github.com/Phototonic/openchamber-progress/blob/main/docs/setup.md';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const detailsLines = (shown: ReturnType<typeof renderSetup>) => shown.nodes(shown.node('setup-details')).filter(n => n.tag === 'p' || n.tag === 'button').map(n => n.text);
const OBSERVATIONS: Observation[] = ['unknown', 'not-observed', 'matching', 'different'];

for (const locale of LOCALES) for (const observation of OBSERVATIONS) test(`configured ${locale}/${observation}: status lines, full-access sentence, conditional lines, guide link, nothing else`, () => {
  const words = copy.managedCopy(locale);
  const shown = renderSetup({locale, observation, open: () => {}});
  const store = words.configured;
  const load = {unknown: words.unknown, 'not-observed': words.missing, matching: words.matching, different: null}[observation];
  const lines = detailsLines(shown);
  // The delivery mode is always reported as unknown by the service, so the restart line is present;
  // the reload caveat is present unless the observation matches.
  const expected = [store, ...(load ? [load] : []), STATUS[locale].fullAccess, STATUS[locale].restart, ...(observation === 'matching' ? [] : [STATUS[locale].reload]), STATUS[locale].guide];
  assert.deepEqual(lines, expected);
  for (const gone of [words.observation, words.privilege, words.lifecycle, words.reach]) assert.ok(!shown.text.includes(gone));
  if (observation === 'different') {
    // The differing-bytes warning stays visible outside the closed disclosure and stays warning-only.
    const warning = shown.node('managed-integrity-warning');
    assert.ok(warning && !shown.nodes(shown.node('setup-details')).includes(warning));
    assert.ok(shown.nodes(warning).some(n => n.text === words.warning));
    assert.ok(shown.has('setup-disable'), 'the warning does not remove the control');
  }
});

// Expected wording, written out so a change to the catalog is a deliberate test edit.
const STATUS = {
  en: {fullAccess: 'Plugin code and the progress service run with your full account access.', restart: 'Stopping or changing recording may need an OpenCode restart, so it may not stop at once.', reload: 'The current version may need a reload or an OpenCode restart to load. Not every session does.', guide: 'How setup works'},
  ru: {fullAccess: 'Код плагина и сервис прогресса работают с полными правами вашей учётной записи.', restart: 'Для остановки или изменения записи может потребоваться перезапуск OpenCode, поэтому она может остановиться не сразу.', reload: 'Для загрузки текущей версии может понадобиться перезагрузка или перезапуск OpenCode. Не каждой сессии это нужно.', guide: 'Как работает настройка'},
  'zh-CN': {fullAccess: '插件代码和进度服务以你的完整账户权限运行。', restart: '停止或更改记录可能需要重启 OpenCode，因此可能不会立即停止。', reload: '加载当前版本可能需要重新加载或重启 OpenCode，并非每个会话都需要。', guide: '设置的工作方式'},
} as const;

test('the full-access sentence is the first sentence of the shared privilege paragraph, word for word', () => {
  for (const locale of LOCALES) assert.ok(copy.managedCopy(locale).privilege.startsWith(STATUS[locale].fullAccess), locale);
});

test('the guide link is withheld when the host offers no opener, and it is a button, not an address', () => {
  assert.ok(!renderSetup({}).has('setup-guide-link'));
  const link = renderSetup({open: () => {}}).node('setup-guide-link');
  assert.equal(link.tag, 'button');
  assert.equal(link.type, 'button');
  assert.equal(link.attrs.href, undefined);
});

test('the guide link asks the host opener once, only on activation, with the fixed address', () => {
  const opened: string[] = [];
  const shown = renderSetup({open: url => opened.push(url)});
  assert.equal(opened.length, 0, 'rendering and showing the details make no request');
  renderSetup({open: url => opened.push(url)}); // a repaint is not an activation either
  assert.equal(opened.length, 0);
  shown.node('setup-guide-link').click();
  assert.deepEqual(opened, [GUIDE]);
  assert.equal(opened[0], GUIDE);
});

test('the guide link is a fixed address that never comes from service data', () => {
  const source = readFileSync(new URL('../../ui/shared/setup.ts', import.meta.url), 'utf8');
  assert.equal(source.split(GUIDE).length - 1, 1, 'one definition of the address');
  assert.ok(!/window\.open|location\.(href|assign|replace)|fetch\(/.test(source.slice(source.indexOf('function setupGuideLink'), source.indexOf('let managedRequestSerial'))), 'no direct navigation or request');
});

test('delivery mode: only a positively known watched file omits the restart line; the reload line follows the observation', () => {
  const {setupStatusTail} = renderSetup().exports;
  for (const locale of LOCALES) {
    for (const mode of ['unknown', 'caller-owned', 'content-fallback', '']) assert.equal(setupStatusTail({mode, observation: 'matching'}, locale).restart, STATUS[locale].restart, `${locale}/${mode}`);
    assert.equal(setupStatusTail({mode: 'watched', observation: 'matching'}, locale).restart, null);
    for (const observation of OBSERVATIONS) assert.equal(setupStatusTail({mode: 'watched', observation}, locale).reload, observation === 'matching' ? null : STATUS[locale].reload, `${locale}/${observation}`);
    // Watched file with a matching observation: the store line, the observation line, the sentence and the link only.
    const tail = setupStatusTail({mode: 'watched', observation: 'matching'}, locale);
    assert.deepEqual([tail.fullAccess, tail.restart, tail.reload, tail.guide], [STATUS[locale].fullAccess, null, null, STATUS[locale].guide]);
  }
});

test('unconfigured and invalid details keep the full paragraphs', () => {
  for (const configuration of ['unconfigured', 'invalid'] as const) for (const locale of LOCALES) {
    const words = copy.managedCopy(locale), shown = renderSetup({locale, configuration, verified: false, captureEnabled: null});
    for (const fact of [words.observation, words.privilege, words.lifecycle, words.reach]) assert.ok(shown.text.includes(fact), `${configuration}/${locale}`);
    assert.ok(!shown.has('setup-guide-link'));
  }
});

for (const action of ['managed-enable', 'managed-disable', 'managed-migrate'] as const) for (const locale of LOCALES) test(`review card ${action}/${locale} is unchanged`, () => {
  const words = copy.managedCopy(locale);
  const shown = renderSetup({locale, review: action, open: () => {}});
  const card = shown.node('setup-review');
  assert.ok(card);
  const text = shown.nodes(card).filter(n => n.tag === 'p' || n.tag === 'h3').map(n => n.text);
  const title = action === 'managed-migrate' ? words.migrate : action === 'managed-enable' ? words.enable : words.disable;
  const effect = action === 'managed-migrate' ? words.switchEffect : words.controlEffect;
  assert.deepEqual(text, [title, words.privilege, words.lifecycle, words.reach, effect]);
  assert.ok(!shown.nodes(card).some(n => n.dataset.testid === 'setup-guide-link'));
});

// Surfaces that reuse the shared copy: the catalogs and the support summary are pinned to their text
// before this change (sha-256 of the JSON), so any edit to them is deliberate.
const PINS = {
  en: '1b39f3079840eca50146dd25ef5af7b792169d671cc4bb0d0b47734ebdcd84ac',
  ru: 'c004063039a5daeed35c1f4fbe008a08f2f1e2e731de516ff6b76037af2c8177',
  'zh-CN': 'a8642f7f936104f2529bb0d06439c1e8b7b06b82d345fdfbd56aef1a6411bbd4',
} as const;
for (const locale of LOCALES) test(`shared managed copy ${locale} (Advanced details, Reporting health, review steps) is byte-for-byte unchanged`, () => {
  assert.equal(hash(copy.managedCopy(locale)), PINS[locale]);
});

test('the copied support summary is byte-for-byte unchanged', () => {
  const facts = {service: 'observed', installation: 'managed-configured', loaded: 'unknown', capture: 'on', report: 'not-checked', scope: 'unknown', viewer: 'unknown', version: '1.2.3'} as never;
  const summary = supportSummary(facts);
  assert.equal(summary.split('\n').length, 16);
  assert.equal(hash(summary), '7d5068c7b47008eacef92dc88a38eb78cc8e7d6992e5c9f109118ac1ff301dcb');
});

// The review and confirmation steps: the whole card's text, per action and language, pinned to what it
// read before this change (sha-256 of the node lines).
const CARD_PINS: Record<string, string> = {
  'managed-enable/en': 'f2b21f6abb94e0cd7bae6f0f0044cae1ad1a026f2b6f4bb12d84e38e4b3df044',
  'managed-enable/ru': '3f2db1542891febdd613b639133a2a20d2af5b6507a282ace4a05a91614b4972',
  'managed-enable/zh-CN': '0a6b7049d01767c6395dfd1ca3eb42cd5bfbf5a9c563879154637eae699985b8',
  'managed-disable/en': '668fd4e3eaa5d4a578e22fceef42aae74efe2f835d16337232fc72c77e3f5964',
  'managed-disable/ru': 'e3618d5d3e1235453baf32459374989cf64160107e16857e9597ce2814a36c23',
  'managed-disable/zh-CN': '9c907dd4136f05dbef8c46f5c5c6dfe2b5e0d2744703b1e9a74ed031a8b2443f',
  'managed-migrate/en': '71a8344614c3a486d40c4aa8f31208bcc0b1160a074143a3a49620777b04ac4d',
  'managed-migrate/ru': '1e9273be422b8d24ea8afade1c85b075fc2c1225083c43cf7c3cc8a8bf3662a2',
  'managed-migrate/zh-CN': 'c59528fdb3dead7255bdc09963e95942a574bd17af77ee32ddbe38670edfb9cf',
};
for (const action of ['managed-enable', 'managed-disable', 'managed-migrate'] as const) for (const locale of LOCALES) test(`review card ${action}/${locale} reads byte-for-byte as before`, () => {
  const shown = renderSetup({locale, review: action, open: () => {}});
  const card = shown.node('setup-review');
  const lines = shown.nodes(card).filter(n => n.text).map(n => `${n.dataset.testid ?? n.tag}: ${n.text}`).join('\n');
  const digest = createHash('sha256').update(lines).digest('hex');
  assert.equal(digest, CARD_PINS[`${action}/${locale}`]);
});

// The setup guide address is the interface's only fixed outbound address. Any other absolute URL in the
// guest sources (the SVG namespace identifier aside, which is never requested) fails this test, so the
// documented claim cannot silently stop being true.
test('the setup guide address is the only fixed outbound address in the guest sources', () => {
  const sourcesOf = (dir: URL): URL[] => readdirSync(dir, {withFileTypes: true}).flatMap(entry =>
    entry.isDirectory() ? sourcesOf(new URL(`${entry.name}/`, dir)) : entry.name.endsWith('.ts') ? [new URL(entry.name, dir)] : []);
  const found: string[] = [];
  for (const dir of ['shared', 'panel', 'page', 'status']) for (const file of sourcesOf(new URL(`../../ui/${dir}/`, import.meta.url))) {
    for (const url of readFileSync(file, 'utf8').match(/https?:\/\/[^\s'"`)\\]+/g) ?? []) if (url !== 'http://www.w3.org/2000/svg') found.push(`${file.pathname.split('/ui/')[1]}: ${url}`);
  }
  assert.deepEqual(found, [`shared/setup.ts: ${GUIDE}`]);
});
