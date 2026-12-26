import type { LoadedPlugin } from '@ascendo/core/harness';
import type { PlannedInputs } from '@ascendo/reporter';

import type { Case } from '#run/discover/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { pinConflictOf } from '#run/pin/guard.ts';
import { readPin } from '#run/pin/history.ts';

import { caseDefinition } from './definition.ts';
import { SharedFiles } from './shared.ts';

interface Sources {
	readonly root: string;
	readonly plugins: readonly LoadedPlugin[];
}

export type PreparePin = ReturnType<typeof preparePins>;

/** Every Harness of an Invocation compares its Cases with the files of the same Plugins. */
export function preparePins({ root, plugins }: Sources) {
	const sharedFiles = new SharedFiles(root, plugins);

	/** What the invocation compares with the pin. The definitions read the same memoized digests as the session keys. */
	return async function preparePin(invocation: Invocation, cases: readonly Case[]) {
		const { run } = invocation.settings;
		const [pinned, ...definitions] = await Promise.all([
			readPin(invocation.root, run.harness),
			...cases.values().map(async evalCase => {
				const { id, plugins } = evalCase;
				const { digest, external } = await caseDefinition(invocation, evalCase);
				const shared = await sharedFiles.of(external, plugins);
				return [id, { digest, plugins, shared }] as const;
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
		} satisfies PlannedInputs;
		return { inputs, pinned, conflict: pinConflictOf(run.harness, inputs, pinned) };
	};
}
