import { AscendoError } from '@ascendo/core';
import {
	GraderTallies,
	type FinishedRun,
	type Report,
	type GraderSummary,
	type RoleVerdict,
} from '@ascendo/reporter';
import { z } from 'zod';

import type { ReportFile } from '#report.ts';
import { gradeResult } from '#run/comparisons.ts';
import { PIN_VERSION, type Pin, type PinInputs } from '#run/pin/file.ts';
import type { Snapshot } from '#run/pin/history.ts';
import { shortReportId } from '#run/report-id.ts';
import { roleLabel } from '#run/role.ts';

/** How many complete `full` reports a rejection lists to pick from. */
const RECENT = 5;

export interface FullSource extends Pick<Report, 'id' | 'startedAt' | 'version' | 'globs'> {
	readonly inputs: PinInputs;
	readonly cases: Pin['cases'];
	readonly turns: Pin['turns'];
	readonly stopped?: Report['stopped'];
	readonly mode: 'full';
	readonly incomplete?: boolean;
	readonly verdicts: readonly Pick<RoleVerdict, 'role' | 'verdict'>[];
}

/** The report that `prefix` names cannot be pinned. */
interface RefusedReport {
	readonly reason: 'unknown' | 'unreadable' | 'lite' | 'incomplete' | 'stopped' | 'subset';
	readonly prefix: string;
}

/** `prefix` names more than one report. */
interface AmbiguousPrefix {
	readonly reason: 'ambiguous';
	readonly prefix: string;
	readonly matches: readonly string[];
}

interface TiedReports {
	readonly reason: 'tied';
	readonly startedAt: string;
	readonly matches: readonly string[];
}

interface NoEligibleReport {
	readonly reason: 'none';
}

export type Rejection = RefusedReport | AmbiguousPrefix | TiedReports | NoEligibleReport;

export class PinSourceError extends AscendoError {
	override readonly name = 'PinSourceError';
	readonly harness: string;
	readonly rejection: Rejection;
	constructor(harness: string, rejection: Rejection, recent: readonly FullSource[]) {
		super([`\`${harness}\`: ${reasonText(rejection)}`, ...recentLines(recent)].join('\n'));
		this.harness = harness;
		this.rejection = rejection;
	}
}

function reasonText(rejection: Rejection) {
	switch (rejection.reason) {
		case 'unknown':
			return `No retained Pin or local report ID starts with \`${rejection.prefix}\`.`;
		case 'ambiguous':
			return `\`${rejection.prefix}\` starts several report IDs: ${rejection.matches.map(id => `\`${id}\``).join(', ')}. Give more characters.`;
		case 'none':
			return 'No eligible local report. Run `asc run full` for the whole suite or give the ID of a retained Pin.';
		case 'tied':
			return `Several eligible reports started at \`${rejection.startedAt}\`: ${rejection.matches.map(id => `\`${id}\``).join(', ')}. Give one report ID.`;
		case 'unreadable':
			return `Report \`${rejection.prefix}\` was written by another version of Ascendo or is not a valid report.`;
		case 'lite':
			return `Report \`${rejection.prefix}\` is a lite report. It runs only the first wave. Only a full report can be pinned.`;
		case 'incomplete':
			return 'A failed Turn assertion blocked Cases. Resolve the failed assertion before creating a Pin.';
		case 'stopped':
			return `Report \`${rejection.prefix}\` is from a stopped invocation. It did not finish every run.`;
		case 'subset':
			return `Report \`${rejection.prefix}\` covers only the cases that its globs selected. A pin covers the whole suite.`;
	}
}

function recentLines(recent: readonly FullSource[]) {
	return recent.length === 0
		? []
		: [
				'The newest complete full reports of the whole suite:',
				...recent.map(
					({ id, startedAt, verdicts }) =>
						`  \`${shortReportId(id)}\`  ${startedAt}  ${verdicts.map(({ role, verdict }) => `${roleLabel(role)} ${verdict}`).join(', ')}`,
				),
			];
}

/** Resolve a prefix across both sources. A retained Pin takes priority for the same ID. */
export function pickSource(pins: Iterable<Snapshot>, files: Iterable<ReportFile>, prefix: string) {
	const key = prefix.toLowerCase();
	const matches = new Map<string, Snapshot | ReportFile>();
	for (const pin of pins) {
		if (pin.report.startsWith(key)) matches.set(pin.report, pin);
	}

	for (const file of files) {
		if (file.id.startsWith(key) && !matches.has(file.id)) matches.set(file.id, file);
	}

	const [only] = matches.values();
	if (typeof only === 'undefined') return { reason: 'unknown', prefix } satisfies Rejection;

	return matches.size > 1
		? ({
				reason: 'ambiguous',
				prefix,
				matches: matches.keys().toArray().sort(),
			} satisfies Rejection)
		: only;
}

/** Read through the newest eligible start time. Tied reports require an explicit ID. */
export async function latestReport(files: Iterable<ReportFile>, read: ReadSource) {
	let latest: FullSource | undefined;
	const tied: string[] = [];
	for (const file of files) {
		if (typeof latest !== 'undefined' && file.startedAt !== latest.startedAt) break;
		if (file.mode !== 'full') continue;

		// oxlint-disable-next-line no-await-in-loop -- Stop once the newest eligible time is resolved.
		const report = pinnableOf(await read(file));
		if (typeof report === 'string') continue;
		latest ??= report;
		tied.push(report.id);
	}

	if (typeof latest === 'undefined') return { reason: 'none' } satisfies Rejection;
	return tied.length === 1
		? latest
		: ({
				reason: 'tied',
				startedAt: latest.startedAt,
				matches: tied.sort(),
			} satisfies Rejection);
}

type ReadSource = (file: ReportFile) => Promise<FullSource | undefined>;

/** The newest eligible alternatives to an explicitly requested report. */
export async function recentReports(
	files: Iterable<ReportFile>,
	read: ReadSource,
	skip?: ReportFile,
) {
	const found: FullSource[] = [];
	for (const file of files) {
		if (file === skip || file.mode !== 'full') continue;

		// oxlint-disable-next-line no-await-in-loop -- Stop when there are enough alternatives.
		const picked = pinnableOf(await read(file));
		if (typeof picked !== 'string') found.push(picked);
		if (found.length === RECENT) break;
	}

	return found;
}

export function pinSourceOf(report: Report | undefined) {
	if (report?.mode !== 'full') return;

	const { version, id, startedAt, inputs, globs, verdicts, stopped } = report;

	const errors = new Map<string, { baseline: FinishedRun[]; plugin: FinishedRun[] }>();
	for (const run of report.runs) {
		switch (run.status) {
			case 'completed':
			case 'interrupted':
				continue;

			case 'errored': {
				const group = errors.getOrInsertComputed(run.case, () => ({
					baseline: [],
					plugin: [],
				}));
				group[run.condition].push(run);
				break;
			}
		}
	}

	// The current Suite supplies each Role when it compares against this Pin.
	const cases: Pin['cases'] = [];
	for (const { id, baseline, plugin, triggers } of report.cases) {
		if (!Object.hasOwn(inputs.definitions, id) || !Object.hasOwn(inputs.observed, id)) {
			return;
		}

		const definition = inputs.definitions[id];
		const observed = inputs.observed[id];
		if (typeof definition === 'undefined' || typeof observed === 'undefined') return;

		const { runs, total, passes, finished } = plugin.summary;
		if (total > runs || baseline.summary.total > baseline.summary.runs) return;

		const { baseline: baselineErrors = [], plugin: pluginErrors = [] } = errors.get(id) ?? {};
		const tallies = {
			baseline: graderTallies(baseline.graders, baselineErrors),
			plugin: graderTallies(plugin.graders, pluginErrors),
		};

		let graders: Pin['cases'][number]['graders'];
		try {
			graders = GraderTallies.parse(tallies);
		} catch (error) {
			if (error instanceof z.ZodError) return;
			throw error;
		}

		cases.push({
			id,
			definition: definition.digest,
			observed,
			graders,
			baseline: { runs: baseline.summary.runs, total: baseline.summary.total },
			plugin: { runs, total, details: { passes, finished, triggers } },
		});
	}

	const turns: Pin['turns'] = [];
	for (const { id, recordings, triggers } of report.turns) {
		const definition = inputs.turns[id];
		if (typeof definition === 'undefined') return;
		turns.push({ id, definition, recordings, triggers });
	}

	return {
		version,
		mode: report.mode,
		incomplete:
			(typeof report.incompleteRoles !== 'undefined' && report.incompleteRoles.length > 0) ||
			report.recordings.some(({ blocked }) => blocked.length > 0),
		id,
		startedAt,
		inputs,
		globs,
		verdicts,
		stopped,
		cases,
		turns,
	} satisfies FullSource;
}

export function pinOf({
	id,
	startedAt,
	// Each case and each turn holds its own definition. The observations hold the digests when the runs ran.
	inputs: { definitions: _definitions, observed: _observed, turns: _turns, plugins, ...pinned },
	cases,
	turns,
}: FullSource) {
	return {
		version: PIN_VERSION,
		report: id,
		startedAt,
		...pinned,
		plugins: Object.fromEntries(
			Object.entries(plugins).map(([name, { full }]) => [name, full]),
		),
		cases,
		turns,
	} satisfies Pin;
}

/** Preserve failures on errored Runs even when no Run contributed to scoring. */
function graderTallies(graders: readonly GraderSummary[], errors: readonly FinishedRun[]) {
	const tallies = new Map<string, z.infer<typeof GraderTallies>['plugin'][number]>();
	for (const {
		id,
		summary: { runs, total, passes },
		...counts
	} of graders) {
		tallies.set(id, { id, runs, total, passes, ...counts });
	}

	if (errors.length > 0) {
		const failures = new Map<string, number>();
		for (const { graders } of errors) {
			for (const grade of graders) {
				const { id } = grade;
				tallies.getOrInsertComputed(id, () => ({ id, runs: 0, passes: 0, total: 0 }));
				if (gradeResult(grade, 'errored') === 'failed') {
					const count = failures.get(id) ?? 0;
					failures.set(id, count + 1);
				}
			}
		}

		for (const tally of tallies.values()) {
			tally.errored = { runs: errors.length, failures: failures.get(tally.id) ?? 0 };
		}
	}

	return tallies.values().toArray();
}

/** A report that another version of Ascendo wrote, or a broken one, fails the schema. */
export function pinnableOf<T extends FullSource>(report?: T) {
	if (typeof report === 'undefined') return 'unreadable';
	if (typeof report.stopped !== 'undefined') return 'stopped';
	if (report.incomplete === true) return 'incomplete';
	return report.globs.length === 0 ? report : 'subset';
}
