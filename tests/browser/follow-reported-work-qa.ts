import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import assert from 'node:assert/strict';
import { writeFile } from 'node:fs/promises';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(() => {}, async ({ frame, run, guest, wait, click, hook, node, screenshot }) => {
  const sessions = ['M','map-child','map-linked'].map((id,i) => ({ id, title:id, projectId:'alpha', directory:'/fixture/main', parentId: i ? 'M' : null, archivedAt:null, worktree:null, activity:i ? 'running':'idle', outcome:null, items:[], agent:['build','explorer','reviewer'][i] }));
  const updateLive = (rows: typeof sessions, state = 'ready') => run("qa.sessionCoverage={alpha:[{directory:'/fixture/main',state:" + javascriptLiteral(state) + "}]};qa.setSessions('alpha'," + javascriptLiteral(rows) + ")");
  await updateLive(sessions);
  await click(hook('plan-view-map') + ' button');
  const follow = node(hook('map-follow-working'));
  await wait(follow);
  const initialBorder = await guest("w.getComputedStyle(" + follow + ").boxShadow");
  await click(hook('map-follow-working')); await wait(follow + ".getAttribute('aria-pressed')==='true'");
  assert.notEqual(await guest("w.getComputedStyle(" + follow + ").boxShadow"), initialBorder);
  if (frame === 'page' && process.env.QA_SCREENSHOT) await writeFile(process.env.QA_SCREENSHOT, await screenshot());
  await updateLive(sessions); await updateLive(sessions);
  await wait(follow + ".getAttribute('aria-pressed')==='true'");
  await guest(node(hook('map-card-B')) + ".dispatchEvent(new w.KeyboardEvent('keydown',{key:'ArrowRight',bubbles:true}))");
  await wait(follow + ".getAttribute('aria-pressed')==='false'");
  await click(hook('map-follow-working'));
  await guest(node(hook('map-viewport')) + ".dispatchEvent(new w.PointerEvent('pointerdown',{pointerType:'touch',pointerId:3,bubbles:true,button:0}))");
  await wait(follow + ".getAttribute('aria-pressed')==='false'");
  await click(hook('map-follow-working')); await click(hook('plan-view-list') + ' button'); await click(hook('plan-view-map') + ' button');
  await wait(follow + ".getAttribute('aria-pressed')==='false'");
  assert.equal(await guest("w.matchMedia('(prefers-reduced-motion:reduce)').matches"),true);
});
