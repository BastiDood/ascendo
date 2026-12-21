import { Memo } from '@ascendo/adapter/memo';
import type { LoadedPlugin } from '@ascendo/core/harness';
import type { PlannedInputs } from '@ascendo/reporter';

import type { ModuleGraph } from '#run/digest/index.ts';
import type { Case } from '#run/discover/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { pinConflictOf } from '#run/pin/guard.ts';
import { readPin } from '#run/pin/history.ts';

import { caseDefinition } from './definition.ts';
import { realFilesOf, sharedFilesOf } from './shared.ts';

interface Sources {
	readonly root: string;
	readonly suite: string;
	readonly modules: ModuleGraph;
	readonly plugins: readonly LoadedPlugin[];
}

export type PreparePin = ReturnType<typeof preparePins>;

/** Resolve files shared by Cases and Plugins once across all Harnesses of this Invocation. */
export function preparePins({ plugins, ...suite }: Sources) {
	const sources = {
		...suite,
		plugins: new Map(plugins.map(plugin => [plugin.name, plugin])),
		files: new Memo(realFilesOf),
	};
	const sharedFiles = new Memo(async (evalCase: Case) => await sharedFilesOf(sources, evalCase));

	/** What the invocation compares with the pin. The definitions read the same memoized digests as the session keys. */
	return async function preparePin(invocation: Invocation, cases: readonly Case[]) {
		const { run } = invocation.settings;
		const [definitions, pinned] = await Promise.all([
			Promise.all(
				cases.map(async evalCase => {
					const [digest, shared] = await Promise.all([
						caseDefinition(invocation, evalCase),
						sharedFiles.get(evalCase),
					]);
					return [evalCase.id, { digest, plugins: evalCase.plugins, shared }] as const;
				}),
			),
			readPin(invocation.root, run.harness),
		]);

		const inputs = {
			plugins: Object.fromEntries(
				invocation.plugins.values().map(({ name, scope, digests }) => [
					name,
					{
						full: digests.full,
						surface: digests.surface,
						scope: digests.scope,
						executes: scope.executes,
						excerpts: Object.fromEntries(digests.excerpts),
					},
				]),
			),
			run,
			definitions: Object.fromEntries(definitions),
		} satisfies PlannedInputs;
		return { inputs, pinned, conflict: pinConflictOf(run.harness, inputs, pinned) };
	};
}
