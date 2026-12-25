import { Memo } from '@ascendo/adapter/memo';
import type { LoadedPlugin } from '@ascendo/core/harness';
import type { PlannedInputs } from '@ascendo/reporter';

import type { ModuleGraph } from '#run/digest/index.ts';
import { turnKey, type Case, type Turn } from '#run/discover/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { pinConflictOf } from '#run/pin/guard.ts';
import { readPin } from '#run/pin/history.ts';

import { caseDefinition, turnDefinitions } from './definition.ts';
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
		plugins: new Map(plugins.values().map(plugin => [plugin.name, plugin])),
		files: new Memo(realFilesOf),
	};
	const sharedFiles = new Memo(sharedFilesOf.bind(null, sources));

	/** What the invocation compares with the pin. The definitions read the same memoized digests as the session keys. */
	return async function preparePin(invocation: Invocation, cases: readonly Case[]) {
		const { run } = invocation.settings;
		const defined = turnDefinitions(invocation);
		const [pinned, turns, ...definitions] = await Promise.all([
			readPin(invocation.root, run.harness),
			Promise.all(
				turnsOf(cases).map(async turn => [turnKey(turn), await defined.get(turn)] as const),
			),
			...cases.values().map(async evalCase => {
				const [digest, shared] = await Promise.all([
					caseDefinition(invocation, defined, evalCase),
					sharedFiles.get(evalCase),
				]);
				return [evalCase.id, { digest, plugins: evalCase.plugins, shared }] as const;
			}),
		]);

		const inputs = {
			plugins: Object.fromEntries(
				invocation.plugins.values().map(({ name, digests }) => [
					name,
					{
						full: digests.full,
						surface: digests.surface,
						scope: digests.scope,
						opaque: digests.opaque,
						excerpts: Object.fromEntries(digests.excerpts),
					},
				]),
			),
			run,
			definitions: Object.fromEntries(definitions),
			turns: Object.fromEntries(turns),
		} satisfies PlannedInputs;
		return { inputs, pinned, conflict: pinConflictOf(run.harness, inputs, pinned) };
	};
}

/** Each Turn that a Case continues at any depth. */
function turnsOf(cases: Iterable<Case>) {
	const turns = new Set<Turn>();
	for (const { continues } of cases) {
		let turn = continues;
		while (typeof turn !== 'undefined' && !turns.has(turn)) {
			turns.add(turn);
			turn = turn.parent;
		}
	}
	return turns.values();
}
