/** Writes plugin/SKILL.md, the installed copy of the companion's skills, from plugin/guidance.ts. */
import { writeFileSync } from 'node:fs';
import { SKILL_FILE } from '../plugin/guidance.ts';

writeFileSync(new URL('../plugin/SKILL.md', import.meta.url), SKILL_FILE);
