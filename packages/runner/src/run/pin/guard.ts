import { toPosix } from '@ascendo/adapter/paths';
import { AscendoError } from '@ascendo/core';
import { pinConflictText, type PinConflict } from '@ascendo/reporter';
import type { Except } from 'type-fest';

import { currentPinFile } from '#artifacts.ts';
import { CONDITIONS, type Condition } from '#run/condition.ts';

import type { CaseObservations, Pin, PlannedInputs } from './file.ts';
import { chainOf } from './observed.ts';

export { pinConflictText, type PinConflict };

/** The selected Pin that a command must not replace. */
export class PinConflictError extends AscendoError {
	override readonly name = 'PinConflictError';
	readonly conflict: PinConflict;
	constructor(conflict: PinConflict) {
		super(pinConflictText(conflict));
		this.conflict = conflict;
	}
}

/** Absent without a pin, or when no pinned case changed together with what its pinned runs observed. */
export function pinConflictOf(harness: string, inputs: PlannedInputs, pin?: Pin) {
	if (typeof pin === 'undefined') return;

	const conflict = conflictOf(pin, inputs);
	if (typeof conflict === 'undefined') return;

	return {
		...conflict,
		harness,
		file: toPosix(currentPinFile('.', harness)),
	} satisfies PinConflict;
}

/**
 * A pinned case conflicts when its definition changed and the observations of its pinned runs no
 * longer hold for the current plugins. A plugin that no pinned run loaded has nothing to regress from.
 */
export function conflictOf(
	{ report, cases }: Pick<Pin, 'report' | 'cases'>,
	{ definitions, plugins: current }: Pick<PlannedInputs, 'plugins' | 'definitions'>,
) {
	const changedCases: string[] = [];
	const changedPlugins = new Set<string>();
	const sharedFiles = new Set<string>();
	for (const { id, definition, observed } of cases) {
		if (!Object.hasOwn(definitions, id)) continue;

		const now = definitions[id];
		// A removed case, or one that no glob selected, says nothing.
		if (typeof now === 'undefined' || now.digest === definition) continue;

		const changed = new Set(
			CONDITIONS.values().flatMap(condition => unheldOf(observed[condition], current)),
		);
		if (changed.size === 0) continue;

		changedCases.push(id);
		for (const name of changed) changedPlugins.add(name);

		for (const file of now.shared) sharedFiles.add(file);
	}

	if (changedCases.length === 0) return;

	return {
		report,
		cases: changedCases,
		plugins: changedPlugins.values().toArray(),
		shared: sharedFiles.values().toArray(),
	} satisfies Except<PinConflict, 'harness' | 'file'>;
}

/**
 * The plugins whose observation differs from the current digests: the surface digest in the pinned
 * set, the scope digest, or the digest of an observed excerpt. A plugin that the plugin source no
 * longer has differs.
 */
function* unheldOf(observed: CaseObservations[Condition], current: PlannedInputs['plugins']) {
	const chain = new Map(
		chainOf(current, Object.keys(observed)).map(entry => [entry.plugin.name, entry]),
	);
	for (const [name, { surface, scope, excerpts }] of Object.entries(observed)) {
		const now = chain.get(name);
		const holds =
			now?.link.surface === surface &&
			now.link.scope === scope &&
			Object.entries(excerpts).every(([id, digest]) => {
				const { full, excerpts } = now.plugin;
				const currentDigest = id === `${name}:*` ? full : excerpts[id];
				return currentDigest === digest;
			});
		if (!holds) yield name;
	}
}
