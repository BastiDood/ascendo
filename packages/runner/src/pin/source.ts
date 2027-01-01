import { AscendoError } from '@ascendo/core';
import {
	GraderTallies,
	type Report,
	type GraderSummary,
	type RoleVerdict,
	erroredRuns,
	roleLabel,
	shortReportId,
} from '@ascendo/reporter';
import { z } from 'zod';

import type { ReportFile } from '#reports/file.ts';
import { LITE_RUNS } from '#schedule/limits.ts';

import { PIN_VERSION, type Pin, type PinInputs } from './file.ts';
import type { Snapshot } from './history.ts';

/** How many complete `full` reports a rejection lists to pick from. */
const RECENT = 5;

/** A `full` report of the whole suite whose every run finished. Only such a report can be pinned. */
export interface FullSource extends Pick<Report, 'id' | 'startedAt'> {
	readonly inputs: PinInputs;
	readonly cases: Pin['cases'];
	readonly verdicts: readonly Pick<RoleVerdict, 'role' | 'verdict'>[];
}

/** Why a `full` report cannot be pinned. */
type Unpinnable = 'unreadable' | 'stopped' | 'subset' | 'errored' | 'incomplete';

/** The report that `prefix` names cannot be pinned. */
interface RefusedReport {
	readonly reason: 'unknown' | 'lite' | Unpinnable;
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
			return `Report \`${rejection.prefix}\` is a lite report. It stops after at most ${LITE_RUNS} Attempts. Only a full report can be pinned.`;
		case 'stopped':
			return `Report \`${rejection.prefix}\` is from a stopped invocation. It did not finish every run.`;
		case 'incomplete':
			return `Report \`${rejection.prefix}\` has an Unavailable prerequisite. Check the Blocking Grader before running \`asc run full\` again.`;
		case 'errored':
			return `Report \`${rejection.prefix}\` has errored runs. Run \`asc run full\` again.`;
		case 'subset':
			return `Report \`${rejection.prefix}\` covers only the cases that its globs selected. A pin covers the whole suite.`;
	}
}

function recentLines(recent: readonly FullSource[]) {
	return recent.length === 0
		? []
		: [
				'The newest full reports that can be pinned:',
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
		const report = await read(file);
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

type ReadSource = (file: ReportFile) => Promise<FullSource | Unpinnable>;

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
		const picked = await read(file);
		if (typeof picked !== 'string') found.push(picked);
		if (found.length === RECENT) break;
	}

	return found;
}

/** What a Pin takes from a `full` report, or why it cannot be pinned. */
export function pinSourceOf({
	id,
	startedAt,
	inputs,
	globs,
	runs,
	cases: reported,
	verdicts,
	stopped,
}: Report) {
	if (typeof stopped !== 'undefined') return 'stopped';
	if (globs.length > 0) return 'subset';
	if (typeof erroredRuns(runs) !== 'undefined') return 'errored';

	const sessions = new Map<string, Set<string>>();
	for (const run of runs) {
		if (run.status === 'interrupted') return 'incomplete';

		const own = sessions.getOrInsertComputed(run.case, () => new Set<string>());
		for (const { id } of run.messages) own.add(id);
	}

	// The current Suite supplies each Role when it compares against this Pin.
	const cases: Pin['cases'] = [];
	for (const { id, baseline, plugin, triggers } of reported) {
		if (!Object.hasOwn(inputs.definitions, id) || !Object.hasOwn(inputs.observed, id)) {
			return 'unreadable';
		}

		const definition = inputs.definitions[id];
		const observed = inputs.observed[id];
		if (typeof definition === 'undefined' || typeof observed === 'undefined') {
			return 'unreadable';
		}

		const { runs, total, passes } = plugin.summary;

		const tallies = {
			baseline: graderTallies(baseline.graders),
			plugin: graderTallies(plugin.graders),
		};

		let graders: Pin['cases'][number]['graders'];
		try {
			graders = GraderTallies.parse(tallies);
		} catch (error) {
			if (error instanceof z.ZodError) return 'unreadable';
			throw error;
		}

		const entry: Pin['cases'][number] = {
			id,
			definition: definition.digest,
			observed,
			sessions: sessions.get(id)?.values().toArray().sort() ?? [],
			graders,
			baseline: { runs: baseline.summary.runs, total: baseline.summary.total },
			plugin: { runs, total, details: { passes, triggers } },
		};

		if (typeof baseline.summary.totalUpper !== 'undefined') {
			entry.baseline.totalUpper = baseline.summary.totalUpper;
		}
		if (typeof plugin.summary.totalUpper !== 'undefined') {
			entry.plugin.totalUpper = plugin.summary.totalUpper;
		}
		cases.push(entry);
	}

	return { id, startedAt, inputs, verdicts, cases } satisfies FullSource;
}

export function pinOf({
	id,
	startedAt,
	// Each case holds its own definition. The observations hold the digests when the runs ran.
	inputs: { definitions: _definitions, observed: _observed, plugins, ...pinned },
	cases,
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
	} satisfies Pin;
}

function graderTallies(graders: readonly GraderSummary[]) {
	return Array.from(graders, ({ id, summary: { runs, total, passes }, ...counts }) => ({
		id,
		runs,
		total,
		passes,
		...counts,
	}));
}
