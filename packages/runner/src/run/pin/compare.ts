import { compareCodeUnits } from '@ascendo/adapter/order';
import type { PinChange, PinComparison } from '@ascendo/reporter';

import { CONDITIONS, type Condition } from '#run/condition.ts';
import { digestValue } from '#run/digest/index.ts';
import type { PlannedTurn } from '#run/plan/index.ts';
import type { Role } from '#run/role.ts';
import { judgeRoles, NON_REGRESSION, type JudgedCase, type Tally } from '#run/score/index.ts';
import { PARTS } from '#run/stale.ts';

import { PIN_VERSION, type CaseObservations, type Pin, type PinInputs } from './file.ts';

/** A case of a report with its definition and the tallies of both conditions. */
export interface PinCase {
	readonly id: string;
	readonly role: Role;
	readonly definition: string;
	readonly baseline: Tally;
	readonly plugin: Tally;
}

type PinnedGraders = NonNullable<Pin['cases'][number]['graders']>;

/** A case of a pinned report with what its runs observed. */
export interface SourceCase extends PinCase {
	readonly graders?: PinnedGraders;
	readonly plugin: Pin['cases'][number]['plugin'];
	readonly observed: CaseObservations;
}

/** A complete `full` report as `asc pin` reads it. */
export interface PinSource {
	readonly id: string;
	readonly startedAt: string;
	readonly inputs: PinInputs;
	readonly cases: readonly SourceCase[];
}

export type { PinChange, PinComparison, SettingChange } from '@ascendo/reporter';

/** What a report summarizes of a case. */
interface ReportCase {
	readonly id: string;
	readonly role: Role;
	readonly baseline: { readonly summary: Tally };
	readonly plugin: { readonly summary: Tally };
}

/** The cases of a report with the tallies of both conditions and their definitions. */
export function casesOf(cases: readonly ReportCase[], definitions: PinInputs['definitions']) {
	return cases.map(
		({ id, role, baseline, plugin }) =>
			({
				id,
				role,
				definition: definitionOf(definitions, id),
				baseline: baseline.summary,
				plugin: plugin.summary,
			}) satisfies PinCase,
	);
}

/** `runSuite` defines every case. A missing one is thus a bug. */
function definitionOf(definitions: PinInputs['definitions'], id: string) {
	const definition = definitions[id];
	if (typeof definition === 'undefined') throw new TypeError(`The report defines no case ${id}.`);
	return definition.digest;
}

export function pinOf({
	id,
	startedAt,
	// Each case holds its own definition and observations. The observations hold the digests when its runs ran.
	inputs: { definitions: _definitions, observed: _observed, plugins, ...pinned },
	cases,
}: PinSource) {
	return {
		version: PIN_VERSION,
		report: id,
		startedAt,
		...pinned,
		plugins: Object.fromEntries(
			Object.entries(plugins).map(([name, { full }]) => [name, full]),
		),
		// The role is read from the current suite, so that a pin survives a change of role.
		cases: cases.map(({ role: _role, ...entry }) => entry),
	} satisfies Pin;
}

/** Only a case whose definition matches the pin measures the same thing as its pinned runs. */
export function comparePin(
	pin: Pin,
	inputs: PinInputs,
	cases: readonly PinCase[],
	roots?: ReadonlyMap<string, PlannedTurn>,
) {
	const matched = matchedOf(pin.cases, cases);
	const counted = new Set(matched.values().map(({ entry: { id } }) => id));

	return {
		report: pin.report,
		startedAt: pin.startedAt,
		changes: changesOf(pin, inputs),
		graders: Object.fromEntries(graderEntries(matched)),
		cases: Object.fromEntries(
			matched.values().map(({ reference }) => [reference.id, reference.plugin]),
		),
		changed: cases.reduce<string[]>((ids, { id }) => {
			if (!counted.has(id)) ids.push(id);
			return ids;
		}, []),
		baseline: judgeAgainstPin(matched, 'baseline', roots),
		plugin: judgeAgainstPin(matched, 'plugin', roots),
	} satisfies PinComparison;
}

/** A case of the report with the pinned case whose definition it matches. */
interface MatchedCase<Case> {
	readonly entry: Case;
	readonly reference: Pin['cases'][number];
}

function* graderEntries(matched: readonly MatchedCase<PinCase>[]) {
	for (const {
		reference: { id, graders },
	} of matched) {
		if (typeof graders !== 'undefined') yield [id, graders] as const;
	}
}

function matchedOf<Case extends PinCase>(pinnedCases: Pin['cases'], cases: readonly Case[]) {
	const pinned = new Map(pinnedCases.values().map(entry => [entry.id, entry]));

	return cases.reduce<MatchedCase<Case>[]>((matched, entry) => {
		const reference = pinned.get(entry.id);
		if (typeof reference !== 'undefined' && reference.definition === entry.definition) {
			matched.push({ entry, reference });
		}

		return matched;
	}, []);
}

function changesOf(
	{ versions: pinnedVersions, plugins: pinnedPlugins, run: { settings: pinned } }: Pin,
	{ versions, plugins, run: { settings: running } }: PinInputs,
) {
	const changes: PinChange[] = [];
	for (const condition of CONDITIONS) {
		for (const part of PARTS) {
			const from = pinnedVersions[condition][part];
			const to = versions[condition][part];
			// Without pinned votes, the current ones have nothing to compare with.
			const isCompared = from.length > 0;
			// A part of the pinned runs, such as the first attempts, can have fewer versions.
			const isKnown = to.every(version => from.includes(version));
			if (isCompared && !isKnown) {
				changes.push({ input: 'versions', condition, part, from, to });
			}
		}
	}

	const names = new Set([...Object.keys(pinnedPlugins), ...Object.keys(plugins)]);
	for (const name of [...names].sort(compareCodeUnits)) {
		if (pinnedPlugins[name] !== plugins[name]?.full) {
			changes.push({ input: 'plugin', name });
		}
	}

	const keys = new Set([...Object.keys(pinned), ...Object.keys(running)]);
	for (const key of [...keys].sort(compareCodeUnits)) {
		const from = pinned[key] ?? null;
		const to = running[key] ?? null;
		if (digestValue(from) !== digestValue(to)) {
			changes.push({ input: 'setting', key, from, to });
		}
	}

	return changes;
}

function judgeAgainstPin(
	matched: readonly MatchedCase<PinCase>[],
	condition: Condition,
	roots: ReadonlyMap<string, PlannedTurn> | undefined,
) {
	const cases = matched.map(
		({ entry, reference }) =>
			({
				id: entry.id,
				role: entry.role,
				subject: entry[condition],
				reference: reference[condition],
			}) satisfies JudgedCase,
	);
	return judgeRoles(cases, () => NON_REGRESSION, roots);
}
