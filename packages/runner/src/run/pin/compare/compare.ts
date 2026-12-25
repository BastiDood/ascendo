import type { PinChange, PinComparison, SettingChange } from '@ascendo/reporter';
import { ascending } from 'd3-array';

import { CONDITIONS, type Condition } from '#run/condition.ts';
import { sameValue } from '#run/digest/index.ts';
import type { Pin, PinInputs } from '#run/pin/file.ts';
import type { PlannedTurn } from '#run/plan/index.ts';
import type { Role } from '#run/role.ts';
import { judgeRoles, NON_REGRESSION, type JudgedCase, type Tally } from '#run/score/index.ts';
import { PARTS } from '#run/stale.ts';

/** A case of a report with its definition and the tallies of both conditions. */
export interface PinCase {
	readonly id: string;
	readonly role: Role;
	readonly definition: string;
	readonly baseline: Tally;
	readonly plugin: Tally;
}

/** What a report summarizes of a case. */
interface ReportCase {
	readonly id: string;
	readonly role: Role;
	readonly baseline: { readonly summary: Tally };
	readonly plugin: { readonly summary: Tally };
}

/** The cases of a report with the tallies of both conditions and their definitions. */
export function casesOf(definitions: PinInputs['definitions'], cases: readonly ReportCase[]) {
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
	if (typeof definition === 'undefined') {
		throw new TypeError(`The report defines no case \`${id}\`.`);
	}
	return definition.digest;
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
		turns: Object.fromEntries(
			pin.turns
				.values()
				.filter(({ id, definition }) => inputs.turns[id] === definition)
				.map(({ id, recordings, triggers }) => [id, { recordings, triggers }]),
		),
		changed: cases.reduce<string[]>((ids, { id }) => {
			if (!counted.has(id)) ids.push(id);
			return ids;
		}, []),
		baseline: judgeAgainstPin('baseline', roots, matched),
		plugin: judgeAgainstPin('plugin', roots, matched),
	} satisfies PinComparison;
}

/** A case of the report with the pinned case whose definition it matches. */
interface MatchedCase<Case> {
	readonly entry: Case;
	readonly reference: Pin['cases'][number];
}

function* graderEntries(matched: Iterable<MatchedCase<PinCase>>) {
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
	{
		versions: pinnedVersions,
		plugins: pinnedPlugins,
		run: { runtime: previous, settings: pinned },
	}: Pin,
	{ versions, plugins, run: { runtime, settings: running } }: PinInputs,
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
	for (const name of names.values().toArray().sort(ascending)) {
		if (pinnedPlugins[name] !== plugins[name]?.full) {
			changes.push({ input: 'plugin', name });
		}
	}

	if (previous !== runtime) {
		changes.push({ input: 'setting', key: 'runtime', from: previous, to: runtime });
	}

	const settings: SettingChange[] = [];
	for (const [key, from] of Object.entries(pinned)) {
		const to = running[key];
		if (typeof to === 'undefined' || !Object.hasOwn(running, key)) {
			settings.push({ input: 'setting', key, from });
		} else if (!sameValue(from, to)) {
			settings.push({ input: 'setting', key, from, to });
		}
	}

	for (const [key, to] of Object.entries(running)) {
		if (!Object.hasOwn(pinned, key)) settings.push({ input: 'setting', key, to });
	}

	for (const change of settings.sort(({ key: a }, { key: b }) => ascending(a, b))) {
		changes.push(change);
	}
	return changes;
}

function judgeAgainstPin(
	condition: Condition,
	roots: ReadonlyMap<string, PlannedTurn> | undefined,
	matched: readonly MatchedCase<PinCase>[],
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
