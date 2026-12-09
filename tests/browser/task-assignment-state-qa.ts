import { writeFile } from 'node:fs/promises';
import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(() => {}, async ({ frame, run, wait, click, hook, node, label, screenshot }) => {
  const sessions = ['M','map-child','map-linked'].map((id,i) => ({ id, title:id, projectId:'alpha', directory:'/fixture/main', parentId: i ? 'M' : null, archivedAt:null, worktree:null, activity:i ? 'running':'idle', outcome:null, items:[], agent:['build','explorer','reviewer'][i] }));
  const updateLive = (rows: typeof sessions, state = 'ready') => run("qa.sessionCoverage={alpha:[{directory:'/fixture/main',state:" + javascriptLiteral(state) + "}]};qa.setSessions('alpha'," + javascriptLiteral(rows) + ")");
  // The recorded run for B is active, but the host can already report its child idle.
  sessions[1].activity = 'idle';
  await updateLive(sessions);
  await click(hook('plan-view-list') + ' button');
  await wait(label('item-B','Assigned to explorer')); await wait(label('item-C','Assigned to reviewer'));
  // Set ASSIGNMENT_SCREENSHOT to photograph the assigned List row for the guide.
  if (frame === 'page' && process.env.ASSIGNMENT_SCREENSHOT) await writeFile(process.env.ASSIGNMENT_SCREENSHOT, await screenshot(hook('item-C')));
  await click(hook('plan-view-map') + ' button');
  await wait(label('map-card-B','Assigned to explorer')); await wait(label('map-card-C','Assigned to reviewer'));
  await wait(label('map-card-B', 'Assigned to explorer · Idle'));
  const card = node(hook('map-card-B'));
  await wait(card + "?.getAttribute('aria-label')?.includes('Assigned to explorer · Idle')");
  await wait("!(/running|active now/i.test(" + card + ".getAttribute('aria-label')))");
  await wait('!' + node(hook('map-card-live-B')) + ' && !' + card + '.dataset.live');
  await updateLive(sessions.map(s => ({...s,agent:''}))); await wait('!' + label('map-card-B','Assigned to explorer'));
  await updateLive(sessions,'loading'); await wait('!' + label('map-card-C','Assigned to reviewer'));
  await updateLive(sessions.map(s => ({...s,projectId:'other'}))); await wait('!' + label('map-card-C','Assigned to reviewer'));
  await updateLive(sessions); await wait(label('map-card-B','Assigned to explorer'));
});
