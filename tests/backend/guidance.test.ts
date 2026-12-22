// The words the companion gives an agent: one source, sizes that stay small, and the rules none of the cuts may lose.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { ACTIVATION_GUIDANCE, COORDINATION, COORDINATION_SKILL, REPORT_CHECKLIST, REPORT_DESCRIPTION, REPORTING, REPORTING_SKILL, SKILL_FILE } from '../../plugin/guidance.ts';
import { DISPATCH_HINT } from '../../plugin/activation.ts';
import { parseReportRequest, REPORT_SCHEMA } from '../../shared/progress.ts';

test('the installed copy is the two skills as written (run scripts/guidance.ts after a change)', () => {
  assert.equal(readFileSync(new URL('../../plugin/SKILL.md', import.meta.url), 'utf8'), SKILL_FILE);
});

test('what every request carries, and what a reporting agent loads, stays small', () => {
  const sizes = { everyRequest: ACTIVATION_GUIDANCE.length + REPORT_DESCRIPTION.length + JSON.stringify(REPORT_SCHEMA).length, reporting: REPORTING.length, coordination: COORDINATION.length };
  assert.ok(ACTIVATION_GUIDANCE.length <= 1_500, `section ${ACTIVATION_GUIDANCE.length}`);
  assert.ok(REPORT_DESCRIPTION.length <= 2_048, `description ${REPORT_DESCRIPTION.length}: whole inside the smallest client cut`);
  assert.ok(sizes.everyRequest <= 9_000, JSON.stringify(sizes));
  assert.ok(sizes.reporting < 4_000, JSON.stringify(sizes));
  assert.ok(sizes.coordination <= 6_000, JSON.stringify(sizes));
});

test('every example is a request the tool accepts', () => {
  const examples = [...`${REPORTING}\n${COORDINATION}\n${REPORT_DESCRIPTION}`.matchAll(/`(\{"op":.*?\})`|```json\s*([\s\S]*?)```/g)].map(m => JSON.parse(m[1] ?? m[2]!));
  assert.ok(examples.length >= 10);
  for (const example of examples) assert.equal(parseReportRequest(example).op, example.op);
  assert.deepEqual([...new Set(examples.map(e => e.op))].sort(), ['change', 'delegate', 'handoff', 'link', 'read', 'relate', 'start']);
});

test('the safety rules are stated where they are needed', () => {
  // Every reporting agent.
  for (const rule of [
    /every mutation a fresh `oid` and the expected `rev`/, /Reuse an `oid` only to resend identical input/, /`busy` proves neither success nor loss: read, then resend/,
    /Report only your assigned tasks, once bound; never siblings, structure or the plan's end/, /Never put secrets, prompts or tool output/, /never replaces it/,
    /Stop reporting to it; do not retry, reopen or recreate it unless the user specifically asks/, /never infer it from order/, /A file write is not readiness, a dispatch is not work start, and worker completion is not accepted handoff/,
  ]) assert.match(REPORTING, rule);
  // An agent whose client drops the section and never loads a skill.
  for (const rule of [/fresh oid and the expected rev/, /Resend only identical input with the same oid/, /never manufacture a file/, /secrets, prompts or tool output/, /do not guess at those/]) assert.match(REPORT_DESCRIPTION, rule);
  // A coordinator.
  for (const rule of [/IDs alone grant no authority/, /never strip the unsupported field and retry/, /A restricted child stays restricted/, /names you as the reporter/, /never for another session/, /Never cut a plan short/, /within one verified source/, /Reading it needs the user's permission/]) assert.match(COORDINATION, rule);
  for (const text of [ACTIVATION_GUIDANCE, REPORT_DESCRIPTION, REPORTING]) assert.ok(text.includes(COORDINATION_SKILL));
  for (const text of [ACTIVATION_GUIDANCE, REPORT_DESCRIPTION, COORDINATION]) assert.ok(text.includes(REPORTING_SKILL));
  for (const text of [ACTIVATION_GUIDANCE, REPORT_DESCRIPTION, REPORTING]) assert.ok(text.includes(REPORT_CHECKLIST));
});

test('an agent hears about OpenSpec wherever it decides how to build a plan, and is not forced into it', () => {
  for (const text of [ACTIVATION_GUIDANCE, REPORT_DESCRIPTION, DISPATCH_HINT]) {
    assert.match(text, /follows an OpenSpec change/);
    assert.match(text, /tasks\.md/);
    assert.match(text, /source/);
  }
  assert.match(REPORTING, /a group per section, a task per checkbox, same order and wording, ticked ones done/);
  assert.match(REPORTING, /If the user asks for another layout, use it and still pass `source`\. Without an OpenSpec change, plan as usual\./);
});
