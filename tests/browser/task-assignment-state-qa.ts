import { javascriptLiteral } from '../../shared/javascript-literal.ts';
import { checkReadingSurfaces } from './reading-surface-fixture.ts';

await checkReadingSurfaces(() => {}, async ({ run, wait, click, hook, label }) => {
  const sessions = ['M','map-child','map-linked'].map((id,i) => ({ id, title:id, projectId:'alpha', directory:'/fixture/main', parentId: i ? 'M' : null, archivedAt:null, worktree:null, activity:i ? 'running':'idle', outcome:null, items:[], agent:['build','explorer','reviewer'][i] }));
  const updateLive = (rows: typeof sessions, state = 'ready') => run("qa.sessionCoverage={alpha:[{directory:'/fixture/main',state:" + javascriptLiteral(state) + "}]};qa.setSessions('alpha'," + javascriptLiteral(rows) + ")");
  await updateLive(sessions);
  await click(hook('plan-view-list') + ' button');
  await wait(label('item-B','Assigned to explorer')); await wait(label('item-C','Assigned to reviewer'));
  await click(hook('plan-view-map') + ' button');
  await wait(label('map-card-B','Assigned to explorer')); await wait(label('map-card-C','Assigned to reviewer'));
  await updateLive(sessions.map(s => ({...s,agent:''}))); await wait('!' + label('map-card-B','Assigned to explorer'));
  await updateLive(sessions,'loading'); await wait('!' + label('map-card-C','Assigned to reviewer'));
  await updateLive(sessions.map(s => ({...s,projectId:'other'}))); await wait('!' + label('map-card-C','Assigned to reviewer'));
  await updateLive(sessions); await wait(label('map-card-B','Assigned to explorer'));
});
