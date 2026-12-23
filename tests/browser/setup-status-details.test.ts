// Setup's configured status details (slim-progress-surfaces 8.1), the guide link's one-shot host open,
// and the proof that the surfaces reusing the shared managed copy did not change.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {readdirSync, readFileSync} from 'node:fs';
import * as copy from '../../ui/shared/managed-copy.ts';
import {setupCopy} from '../../ui/shared/setup-copy.ts';
import {supportSummary} from '../../ui/shared/reporting-health.ts';
import {lines, nodes, renderSetup, texts, type Observation} from './setup-render-harness.ts';

const LOCALES = ['en', 'ru', 'zh-CN'] as const;
const GUIDE = 'https://github.com/Phototonic/openchamber-progress/blob/main/docs/setup.md';
const hash = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex');
const detailsLines = (shown: ReturnType<typeof renderSetup>) => nodes(shown.node('setup-details')).filter(n => n.tagName === 'P' || n.tagName === 'BUTTON').map(n => n.ownText);
const OBSERVATIONS: Observation[] = ['unknown', 'not-observed', 'matching', 'different'];

for (const locale of LOCALES) for (const observation of OBSERVATIONS) test(`configured ${locale}/${observation}: status lines, full-access sentence, conditional lines, guide link, nothing else`, () => {
  const words = copy.managedCopy(locale);
  const shown = renderSetup({locale, observation, open: () => {}});
  const store = words.configured;
  const load = {unknown: words.unknown, 'not-observed': words.missing, matching: words.matching, different: null}[observation];
  const details = detailsLines(shown);
  // The delivery mode is always reported as unknown by the service, so the restart line is present;
  // the reload caveat is present unless the observation matches.
  const expected = [store, ...(load ? [load] : []), STATUS[locale].fullAccess, STATUS[locale].restart, ...(observation === 'matching' ? [] : [STATUS[locale].reload]), STATUS[locale].guide];
  assert.deepEqual(details, expected);
  for (const gone of [words.observation, words.privilege, words.lifecycle, words.reach]) assert.ok(!shown.text.includes(gone));
  if (observation === 'different') {
    // The differing-bytes warning stays visible outside the closed disclosure and stays warning-only.
    const warning = shown.node('managed-integrity-warning');
    assert.ok(warning && !nodes(shown.node('setup-details')).includes(warning));
    assert.ok(texts(warning).includes(words.warning));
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
  assert.equal(link.tagName, 'BUTTON');
  assert.equal(link.type, 'button');
  assert.equal(link.getAttribute('href'), null);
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

for (const action of ['managed-enable', 'managed-disable', 'managed-migrate'] as const) for (const locale of LOCALES) test(`review card ${action}/${locale}: its consequence, then the full wording`, () => {
  const words = copy.managedCopy(locale);
  const shown = renderSetup({locale, review: action, open: () => {}});
  const card = shown.node('setup-review');
  assert.ok(card);
  const text = nodes(card).filter(n => n.tagName === 'P' || n.tagName === 'H3').map(n => n.ownText);
  const title = action === 'managed-migrate' ? words.migrate : action === 'managed-enable' ? words.enable : words.disable;
  const effect = action === 'managed-migrate' ? words.switchEffect : words.controlEffect;
  const own = setupCopy(locale), short = action === 'managed-enable' ? [own.turnOn] : action === 'managed-disable' ? [own.turnOff] : [];
  assert.deepEqual(text, [title, ...short, words.privilege, words.lifecycle, words.reach, effect]);
  // Turning recording on or off keeps the full wording one closed disclosure away; the legacy move shows it at once.
  const full = card.hook('setup-changes');
  assert.equal(!!full, action !== 'managed-migrate');
  if (full) assert.ok(texts(full).includes(words.privilege) && texts(full).includes('/example/store') && !texts(full).includes(short[0]));
  assert.ok(!card.hook('setup-guide-link'));
});

// Surfaces that reuse the shared copy: the catalogs and the support summary are pinned to their text
// before this change (sha-256 of the JSON), so any edit to them is deliberate.
const PINS = {
  en: '0dde55339d357e2252b223c3db4c0a086f4b0f8b79d714d00660d2159a8f90b2',
  ru: '388aac2c83ed6dfb23a3cf823853ed2bdc04c46483345bc499b96a10e1757a4a',
  'zh-CN': '30ddcbb8a8a41e0726d71728f8ff277aff814a12f835206841d299126d1fb248',
} as const;
for (const locale of LOCALES) test(`shared managed copy ${locale} (Advanced details, Reporting health, review steps) is byte-for-byte unchanged`, () => {
  assert.equal(hash(copy.managedCopy(locale)), PINS[locale]);
});

test('the copied support summary is byte-for-byte unchanged', () => {
  const facts = {service: 'observed', installation: 'managed-configured', loaded: 'unknown', capture: 'on', report: 'not-checked', scope: 'unknown', viewer: 'unknown', version: '1.2.3'} as never;
  const summary = supportSummary(facts);
  assert.equal(summary.split('\n').length, 16);
  assert.equal(hash(summary), 'dcc5ad2d71bb4a0efc879e2201890f5cc724d71b5a3749d4a381067795446ea4');
});

// The review and confirmation steps: the whole card's text, per action and language (sha-256 of the node
// lines), so any change to what a person consents to is deliberate.
const CARD_PINS: Record<string, string> = {
  'managed-enable/en': '8f1054b7c777e00942d5a9f9540578a0b2b9609d2c727498675351d7d7b77def',
  'managed-enable/ru': '426b8bf505ca0eb4338b9cab6ab83c3e178d42558241584bdad733eb92e1dc1e',
  'managed-enable/zh-CN': '943649648e7248fad0f10e75e88c715df2c5620d613888b6a38ba9fcc6d793d1',
  'managed-disable/en': '51faebf6c4490de23e03a61ecf342ecc536caf285f06ea1740fc399dbd7d7a76',
  'managed-disable/ru': '22d58fd45f9c601a927f626e3d93a2a020860ade97ef24ade98baf4f9da6f289',
  'managed-disable/zh-CN': 'b0d773e4535c23890fcebcfd1ff8e2dd6b5ff50c82186c71e93659aa62d7ebde',
  'managed-migrate/en': '2fcf93e8bf2e53511d322842adee672aa47f5a4ba90d57cdc32412bf19ad89ba',
  'managed-migrate/ru': '9f6aafaf7d45ee501642f98298def8965ff9162e25ba07ccc0e90fde5406459a',
  'managed-migrate/zh-CN': '1d4de551c0695f27d6807baf60a83eca75f440ca4f53e517c7480dcd81d841d5',
};
for (const action of ['managed-enable', 'managed-disable', 'managed-migrate'] as const) for (const locale of LOCALES) test(`review card ${action}/${locale} reads byte-for-byte as pinned`, () => {
  const shown = renderSetup({locale, review: action, open: () => {}});
  const card = shown.node('setup-review');
  const digest = createHash('sha256').update(lines(card)).digest('hex');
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
