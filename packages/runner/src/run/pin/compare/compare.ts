import type { PinChange, PinComparison, SettingChange } from '@ascendo/reporter';
import { ascending } from 'd3-array';

import { CONDITIONS, type Condition } from '#run/condition.ts';
import { sameValue } from '#run/digest/index.ts';
import type { Pin, PinInputs } from '#run/pin/file.ts';
import type { Role } from '#run/role.ts';
import { judgeRoles, NON_REGRESSION, type JudgedCase, type Tally } from '#run/score/index.ts';
import { PARTS } from '#run/stale.ts';

/** What a report summarizes of a case. */
export interface ReportCase {
	readonly id: string;
	readonly role: Role;
	readonly baseline: { readonly summary: Tally };
	readonly plugin: { readonly summary: Tally };
}

/** Only a case whose definition matches the pin measures the same thing as its pinned runs. */
export function comparePin(pin: Pin, inputs: PinInputs, cases: readonly ReportCase[]) {
	const matched = matchedOf(pin.cases, inputs.definitions, cases);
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
		baseline: judgeAgainstPin('baseline', matched),
		plugin: judgeAgainstPin('plugin', matched),
	} satisfies PinComparison;
}

/** A case of the report with the pinned case whose definition it matches. */
interface MatchedCase {
	readonly entry: ReportCase;
	readonly reference: Pin['cases'][number];
}

function* graderEntries(matched: Iterable<MatchedCase>) {
	for (const {
		reference: { id, graders },
	} of matched) {
		if (typeof graders !== 'undefined') yield [id, graders] as const;
	}
}

function matchedOf(
	pinnedCases: Pin['cases'],
	definitions: PinInputs['definitions'],
	cases: readonly ReportCase[],
) {
	const pinned = new Map(pinnedCases.values().map(entry => [entry.id, entry]));

	return cases.reduce<MatchedCase[]>((matched, entry) => {
		const reference = pinned.get(entry.id);
		if (
			typeof reference !== 'undefined' &&
			reference.definition === definitions[entry.id]?.digest
		) {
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

function judgeAgainstPin(condition: Condition, matched: readonly MatchedCase[]) {
	const cases = matched.map(
		({ entry, reference }) =>
			({
				id: entry.id,
				role: entry.role,
				subject: entry[condition].summary,
				reference: reference[condition],
			}) satisfies JudgedCase,
	);
	return judgeRoles(cases, () => NON_REGRESSION);
}
