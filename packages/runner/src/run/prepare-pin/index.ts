import type { LoadedPlugin } from '@ascendo/core/harness';
import type { PlannedInputs } from '@ascendo/reporter';

import { pinConflictOf } from '#pin/conflict.ts';
import { readPin } from '#pin/history.ts';
import type { Case } from '#suite/discover/index.ts';
import type { PreparedHarness, Start } from '#suite/index.ts';

import { caseDefinition } from './definition.ts';
import { SharedFiles } from './shared.ts';

export type PreparePin = ReturnType<typeof preparePins>;
export type PreparedPin = Awaited<ReturnType<ReturnType<typeof preparePins>>>;

/** Every Harness of an Invocation compares its Cases with the files of the same Plugins. */
export function preparePins(root: string, sources: readonly LoadedPlugin[]) {
	const sharedFiles = new SharedFiles(root, sources);

	/** What the invocation compares with the pin. The definitions read the same memoized digests as the session keys. */
	return async function preparePin({
		settings: { run },
		plugins,
		graders,
		conversations,
	}: PreparedHarness) {
		// Both Conditions of a Case measure the same.
		const measured = new Map<Case, Start>();
		for (const { messages, start } of conversations) {
			for (const { case: evalCase, isSelected } of messages) {
				if (isSelected) measured.set(evalCase, start);
			}
		}

		const [pinned, ...definitions] = await Promise.all([
			readPin(root, run.harness),
			...measured.entries().map(async ([evalCase, start]) => {
				const { id, plugins } = evalCase;
				const { digest, external } = await caseDefinition(
					{ run, graders },
					evalCase,
					start,
				);
				const shared = await sharedFiles.of(external, plugins);
				return [id, { digest, plugins, shared }] as const;
			}),
		]);

		const inputs = {
			plugins: Object.fromEntries(
				plugins.values().map(({ name, digests }) => [
					name,
					{
						full: digests.full,
						surface: digests.surface,
						scope: digests.scope,
						opaque: digests.opaque,
						dependencies: Object.fromEntries(digests.dependencies),
					},
				]),
			),
			run,
			definitions: Object.fromEntries(definitions),
		} satisfies PlannedInputs;
		return { inputs, pinned, conflict: pinConflictOf(run.harness, inputs, pinned) };
	};
}
