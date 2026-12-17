import type { Except } from 'type-fest';

import { currentPinFile } from '#artifacts.ts';
import { AscendoError } from '#errors.ts';
import { toPosix } from '#posix.ts';
import { CONDITIONS, type Condition } from '#run/condition.ts';
import { shortReportId } from '#run/report-id.ts';

import type { CaseObservations, Pin, PlannedInputs } from './file.ts';
import { chainOf } from './observed.ts';

/**
 * Pinned cases that changed together with a plugin that their pinned runs observed. The pin cannot
 * compare such a case, so that a regression of the plugin there would go unnoticed.
 */
export interface PinConflict {
	readonly harness: string;
	/** The ID of the pinned report. */
	readonly report: string;
	/** The pin file, relative to the project root. */
	readonly file: string;
	readonly cases: readonly string[];
	/** The plugins whose pinned observations in these cases no longer hold. */
	readonly plugins: readonly string[];
	/** The files that belong to a plugin and that these cases import. */
	readonly shared: readonly string[];
}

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
export function pinConflictOf(harness: string, pin: Pin | undefined, inputs: PlannedInputs) {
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
		plugins: [...changedPlugins],
		shared: [...sharedFiles],
	} satisfies Except<PinConflict, 'harness' | 'file'>;
}

/**
 * The plugins whose observation differs from the current digests: the surface digest in the pinned
 * set, the scope digest, or the digest of an observed excerpt. A plugin that the plugin source no
 * longer has differs.
 */
function* unheldOf(observed: CaseObservations[Condition], current: PlannedInputs['plugins']) {
	const chain = chainOf(Object.keys(observed), current);
	for (const [name, { surface, scope, excerpts }] of Object.entries(observed)) {
		const link = chain.get(name);
		const plugin = current[name];
		const holds =
			link?.surface === surface &&
			link.scope === scope &&
			Object.entries(excerpts).every(
				([id, digest]) =>
					(id === `${name}:*` ? plugin?.full : plugin?.excerpts[id]) === digest,
			);
		if (!holds) yield name;
	}
}

export function pinConflictText({ harness, report, file, cases, plugins, shared }: PinConflict) {
	const names = AND.format(quoted(plugins));
	const lines = [
		`Cases and plugins both changed since pin \`${shortReportId(report)}\` of \`${harness}\`.`,
		`The pin cannot compare: ${quoted(cases).join(', ')}.`,
		`A regression of ${OR.format(quoted(plugins))} in these cases would go unnoticed.`,
		'A case changes with its files, its imports, its fake servers, and the judge settings.',
	];
	if (shared.length > 0) {
		lines.push(
			'',
			`Both a plugin and these cases use ${AND.format(quoted(shared))}, so that every edit there changes both:`,
			'  - If only the suite needs the file, ignore it in `.ascignore`.',
			'  - If the plugin needs the file, do not import it in the suite.',
		);
	}
	lines.push(
		'',
		'Update cases before plugins:',
		`  1. Restore the pinned version of ${names}.`,
		`  2. Run \`asc run full\` then \`asc pin add ${harness} <report-id>\`.`,
		'  3. Reapply the plugin changes and run `asc run full` again.',
		'',
		`To accept a new reference, remove \`${file}\` and run \`asc pin add ${harness} <report-id>\`.`,
	);
	return lines.join('\n');
}

function quoted(names: readonly string[]) {
	return names.map(name => `\`${name}\``);
}

const AND = new Intl.ListFormat('en', { type: 'conjunction' });
const OR = new Intl.ListFormat('en', { type: 'disjunction' });
