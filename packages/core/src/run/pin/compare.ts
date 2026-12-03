import type { JsonValue } from 'type-fest';

import { compareCodeUnits } from '#order.ts';
import { CONDITIONS, type Condition } from '#run/condition.ts';
import { digestValue } from '#run/digest/index.ts';
import type { Role } from '#run/role.ts';
import {
	judgeRoles,
	NON_REGRESSION,
	type JudgedCase,
	type RoleVerdict,
	type Tally,
} from '#run/score/index.ts';
import { PARTS, type Part } from '#run/stale.ts';

import { PIN_VERSION, type Pin, type PinInputs } from './file.ts';

/** A case of a report, with its definition and the tally of its plugin condition. */
export interface PinCase {
	readonly id: string;
	readonly role: Role;
	readonly definition: string;
	readonly plugin: Tally;
}

/** A case of a complete `full` report, which also has a baseline condition. */
interface FullPinCase extends PinCase {
	readonly baseline: Tally;
}

/** A complete `full` report as `asc pin` reads it. */
export interface PinSource {
	readonly id: string;
	readonly startedAt: string;
	readonly inputs: PinInputs;
	readonly cases: readonly FullPinCase[];
}

/** A harness version made this part of runs of the condition, and of none of its pinned runs. */
interface VersionsChange {
	readonly input: 'versions';
	readonly condition: Condition;
	readonly part: Part;
	readonly from: readonly string[];
	readonly to: readonly string[];
}

/** A plugin changed, or the plugin source gained or lost it; its digest says nothing to a reader. */
interface PluginChange {
	readonly input: 'plugin';
	readonly name: string;
}

/** A setting of the harness changed, such as `model`; `null` stands for a setting that is unset. */
export interface SettingChange {
	readonly input: 'setting';
	readonly key: string;
	readonly from: JsonValue;
	readonly to: JsonValue;
}

/** An input that may change since the pin. */
export type PinChange = VersionsChange | PluginChange | SettingChange;

export interface PinComparison {
	/** The ID of the pinned report. */
	readonly report: string;
	/** The start of the pinned invocation. */
	readonly startedAt: string;
	/** The inputs that differ from the pin. */
	readonly changes: readonly PinChange[];
	/** The cases that the pin does not hold or whose definition changed, which no verdict counts. */
	readonly changed: readonly string[];
	/** The plugin condition against the pinned plugin condition, which decides the exit code. */
	readonly plugin: readonly RoleVerdict[];
}

/** `full` also compares its baseline condition, which `lite` does not run. */
export interface FullPinComparison extends PinComparison {
	/** The baseline condition against the pinned baseline condition: what changed without the plugin. */
	readonly baseline: readonly RoleVerdict[];
}

/** What every report summarizes of a case. */
interface PluginReportCase {
	readonly id: string;
	readonly role: Role;
	readonly plugin: { readonly summary: Tally };
}

/** What a `full` report summarizes of a case. */
interface ReportCase extends PluginReportCase {
	readonly baseline: { readonly summary: Tally };
}

/** The cases of a report with their plugin tallies and definitions. */
export function pluginCasesOf(
	cases: readonly PluginReportCase[],
	definitions: PinInputs['definitions'],
) {
	return cases.map(
		({ id, role, plugin }) =>
			({
				id,
				role,
				definition: definitionOf(definitions, id),
				plugin: plugin.summary,
			}) satisfies PinCase,
	);
}

/** The cases of a `full` report with the tallies of both conditions and their definitions. */
export function casesOf(cases: readonly ReportCase[], definitions: PinInputs['definitions']) {
	return cases.map(
		({ id, role, baseline, plugin }) =>
			({
				id,
				role,
				definition: definitionOf(definitions, id),
				baseline: baseline.summary,
				plugin: plugin.summary,
			}) satisfies FullPinCase,
	);
}

/** `runSuite` and the schema of a report source define every case, so a missing one is a bug. */
function definitionOf(definitions: PinInputs['definitions'], id: string) {
	const definition = definitions[id];
	if (typeof definition === 'undefined') throw new TypeError(`The report defines no case ${id}.`);
	return definition.digest;
}

export function pinOf({ id, startedAt, inputs, cases }: PinSource) {
	// Each case holds its own definition.
	const { definitions: _, ...pinned } = inputs;
	return {
		version: PIN_VERSION,
		report: id,
		startedAt,
		...pinned,
		// The role is read from the current suite, so that a pin survives a change of role.
		cases: cases.map(({ id, definition, baseline, plugin }) => ({
			id,
			definition,
			baseline,
			plugin,
		})),
	} satisfies Pin;
}

/** `comparePin`, and the baseline condition against the pinned baseline condition. */
export function compareFullPin(pin: Pin, inputs: PinInputs, cases: readonly FullPinCase[]) {
	return {
		...comparePin(pin, inputs, cases),
		baseline: judgeAgainstPin(
			matchedOf(pin.cases, cases).map(({ entry, reference }) => ({
				id: entry.id,
				role: entry.role,
				subject: entry.baseline,
				reference: reference.baseline,
			})),
		),
	} satisfies FullPinComparison;
}

/** Only a case whose definition matches the pin measures the same thing as its pinned runs. */
export function comparePin(pin: Pin, inputs: PinInputs, cases: readonly PinCase[]) {
	const matched = matchedOf(pin.cases, cases);
	const counted = new Set(matched.map(({ entry: { id } }) => id));

	return {
		report: pin.report,
		startedAt: pin.startedAt,
		changes: changesOf(pin, inputs),
		changed: cases.flatMap(({ id }) => (counted.has(id) ? [] : [id])),
		plugin: judgeAgainstPin(
			matched.map(({ entry, reference }) => ({
				id: entry.id,
				role: entry.role,
				subject: entry.plugin,
				reference: reference.plugin,
			})),
		),
	} satisfies PinComparison;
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
		if (pinnedPlugins[name] !== plugins[name]) changes.push({ input: 'plugin', name });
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

function judgeAgainstPin(cases: readonly JudgedCase[]) {
	return judgeRoles(cases, () => NON_REGRESSION);
}

function matchedOf<Case extends PinCase>(pinnedCases: Pin['cases'], cases: readonly Case[]) {
	const pinned = new Map(pinnedCases.map(entry => [entry.id, entry]));
	return cases.flatMap(entry => {
		const reference = pinned.get(entry.id);
		return typeof reference !== 'undefined' && reference.definition === entry.definition
			? [{ entry, reference }]
			: [];
	});
}
