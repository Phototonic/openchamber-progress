// Command resolution for the OpenSpec command route: which program file would be started for `openspec`.
// The rules are those of `command-resolve.ts`; this module only describes the tool.
import { isTestedRelease, type CommandResolver } from '../shared/openspec.ts';
import { createToolResolver, type CommandTool, type ResolverOptions } from './command-resolve.ts';

export { MAX_SEARCH_ENTRIES, localForm, nativeFormat, type ResolverDialect } from './command-resolve.ts';

/** A native program, or the package's own entry script run through `node`. */
const OPENSPEC: CommandTool = { name: 'openspec', packageName: '@fission-ai/openspec', isTested: isTestedRelease };

export const createCommandResolver = (options: ResolverOptions = {}): CommandResolver => createToolResolver(OPENSPEC, options);

/** The service's resolver: the system's dialect and the service's confined reader. */
export const commandResolver: CommandResolver = createCommandResolver();
