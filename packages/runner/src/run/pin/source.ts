import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import { AscendoError } from '@ascendo/core';
import { compareCodeUnits } from '@ascendo/adapter/order';
import { ifExists, readJson } from '#run/files.ts';
import type { Mode } from '#run/mode.ts';
import { shortReportId } from '#run/report-id.ts';
import { roleLabel, ROLES } from '#run/role.ts';
import { VERDICTS } from '#run/score/index.ts';
import { REPORT_VERSION } from '#run/version.ts';

import type { SourceCase } from './compare.ts';
import {
	checkTally,
	uniqueIds,
	ConditionGraders,
	PinInputs,
	PinTally,
	PluginDetails,
} from './file.ts';
import { parseTimestamp } from './history.ts';

/** How many complete `full` reports a rejection lists to pick from. */
const RECENT = 5;

/**
 * `<startedAt>-<mode>-<id>.json` as `writeReport` names it, so that a scan reads no `lite` report.
 */
const REPORT_FILE = /-(?<mode>lite|full)-(?<id>[0-9a-f]{32})\.json$/v;

// A report summarizes more of each condition than its tally.
const ReportGraders = z
	.array(
		z
			.object({
				id: z.string(),
				summary: z.object({ ...PinTally.shape, passes: z.number() }),
			})
			.transform(({ id, summary }) => ({ id, ...summary })),
	)
	.pipe(ConditionGraders);

const ReportCondition = z.object({
	summary: z.object(PinTally.shape).check(checkTally),
	graders: ReportGraders.exactOptional(),
});

/**
 * The part of a `full` report that a pin reads; the rest of the report stays unparsed. Each case
 * carries its definition and its observations.
 */
const FullSource = z
	.object({
		version: z.literal(REPORT_VERSION),
		mode: z.literal('full'),
		id: z.string(),
		startedAt: z.string(),
		globs: z.array(z.string()),
		stopped: z.object({ reason: z.string() }).exactOptional(),
		inputs: PinInputs,
		cases: z
			.array(
				z.object({
					id: z.string(),
					role: z.enum(ROLES),
					baseline: ReportCondition,
					plugin: z.object({
						graders: ReportGraders.exactOptional(),
						summary: z
							.object({
								...PinTally.shape,
								passes: PluginDetails.shape.passes,
								finished: PluginDetails.shape.finished,
							})
							.check(checkTally),
					}),
					triggers: PluginDetails.shape.triggers,
				}),
			)
			.check(uniqueIds('Case')),
		verdicts: z.array(z.object({ role: z.enum(ROLES), verdict: z.enum(VERDICTS) })),
	})
	.transform(({ cases, ...report }, { issues }) => {
		const {
			inputs: { definitions, observed },
		} = report;
		const sourced: SourceCase[] = [];
		for (const { id, role, baseline, plugin, triggers } of cases) {
			const definition = definitions[id];
			const observations = observed[id];
			if (typeof definition === 'undefined' || typeof observations === 'undefined') {
				issues.push({
					code: 'custom',
					message: `Case ${id} needs a definition and observations.`,
					input: id,
				});
				return z.NEVER;
			}

			const { runs, total, passes, finished } = plugin.summary;
			const entry: SourceCase = {
				id,
				role,
				definition: definition.digest,
				baseline: baseline.summary,
				plugin: { runs, total, details: { passes, finished, triggers } },
				observed: observations,
			};

			if (typeof baseline.graders === 'undefined' || typeof plugin.graders === 'undefined') {
				sourced.push(entry);
				continue;
			}

			sourced.push({
				...entry,
				graders: { baseline: baseline.graders, plugin: plugin.graders },
			});
		}

		return { ...report, cases: sourced };
	});
export type FullSource = z.infer<typeof FullSource>;

/** The report that `prefix` names cannot be pinned. */
interface RefusedReport {
	readonly reason: 'unknown' | 'unreadable' | 'lite' | 'stopped' | 'subset';
	readonly prefix: string;
}

/** `prefix` names more than one report. */
interface AmbiguousPrefix {
	readonly reason: 'ambiguous';
	readonly prefix: string;
	readonly matches: readonly string[];
}

export type Rejection = RefusedReport | AmbiguousPrefix;

export class PinSourceError extends AscendoError {
	override readonly name = 'PinSourceError';
	readonly harness: string;
	readonly rejection: Rejection;
	constructor(harness: string, rejection: Rejection, recent: readonly FullSource[]) {
		super([`${harness}: ${reasonText(rejection)}`, ...recentLines(recent)].join('\n'));
		this.harness = harness;
		this.rejection = rejection;
	}
}

function reasonText(rejection: Rejection) {
	switch (rejection.reason) {
		case 'unknown':
			return `No report ID starts with ${rejection.prefix}.`;
		case 'ambiguous':
			return `${rejection.prefix} starts the IDs of several reports: ${rejection.matches.join(', ')}. Give more characters.`;
		case 'unreadable':
			return `Report ${rejection.prefix} was written by another version of Ascendo or is not a valid report.`;
		case 'lite':
			return `Report ${rejection.prefix} is a lite report, which runs only the first wave. Only a full report can be pinned.`;
		case 'stopped':
			return `Report ${rejection.prefix} is from a stopped invocation, which did not finish every run.`;
		case 'subset':
			return `Report ${rejection.prefix} covers only the cases that its globs selected. A pin covers the whole suite.`;
	}
}

function recentLines(recent: readonly FullSource[]) {
	return recent.length === 0
		? []
		: [
				'The newest complete full reports of the whole suite:',
				...recent.map(
					({ id, startedAt, verdicts }) =>
						`  ${shortReportId(id)}  ${startedAt}  ${verdicts.map(({ role, verdict }) => `${roleLabel(role)} ${verdict}`).join(', ')}`,
				),
			];
}

/** A report file, named by the mode and the ID of its report. */
export interface ReportFile {
	readonly name: string;
	readonly timestampEnd: number;
	readonly mode: Mode;
	readonly id: string;
}

/** Read only the named report unless a rejection needs recent alternatives. */
export async function chooseReport(directory: string, prefix: string) {
	const names = await ifExists(async () => await readdir(directory));
	const files = typeof names === 'undefined' ? [] : reportFilesOf(names);
	const read = readerOf(directory);
	const named = pickFile(files, prefix);
	let rejection: Rejection;
	if ('reason' in named) {
		rejection = named;
	} else {
		const picked = pinnableOf(await read(named));
		if (typeof picked !== 'string') {
			const { timestamp, id, startedAt } = picked;
			const snapshot = { name: `${timestamp}-${id}.json`, report: id, startedAt };
			return { source: picked, snapshot };
		}

		rejection = { reason: picked, prefix };
	}

	return {
		rejection,
		async recent() {
			if (rejection.reason === 'ambiguous') return [];

			const others = files.filter(file => file.mode === 'full' && file !== named);
			others.sort(({ name: a }, { name: b }) => compareCodeUnits(b, a));
			return await pinnableReports(others, RECENT, read);
		},
	};
}

/** Defer timestamp parsing until a report is read. */
export function reportFilesOf(names: readonly string[]) {
	return names.reduce<ReportFile[]>((found, name) => {
		const match = REPORT_FILE.exec(name);
		if (match === null) return found;

		const { groups, index } = match;
		if (typeof groups === 'undefined') return found;

		const { mode, id } = groups;
		if (typeof mode === 'undefined' || typeof id === 'undefined') return found;

		const fileMode = modeOf(mode);
		if (typeof fileMode !== 'undefined') {
			found.push({ name, mode: fileMode, id, timestampEnd: index });
		}

		return found;
	}, []);
}

/** `REPORT_FILE` matches only the modes. This thus only narrows the type. */
function modeOf(value: string) {
	switch (value) {
		case 'lite':
		case 'full':
			return value;
		default:
			break;
	}
}

/** The file whose ID starts with `prefix`, ignoring case, or why none can be pinned unread. */
export function pickFile(files: readonly ReportFile[], prefix: string) {
	const key = prefix.toLowerCase();
	const named = files.filter(({ id }) => id.startsWith(key));
	const [only] = named;
	if (typeof only === 'undefined') return { reason: 'unknown', prefix } satisfies Rejection;
	if (named.length > 1) {
		const matches = named.map(({ id }) => id);
		return { reason: 'ambiguous', prefix, matches } satisfies Rejection;
	}

	return only.mode === 'lite' ? ({ reason: 'lite', prefix } satisfies Rejection) : only;
}

/** Up to `count` reports that can be pinned, newest first; `read` gives the report of a file name. */
export async function pinnableReports(
	files: Iterable<ReportFile>,
	count: number,
	read: (file: ReportFile) => Promise<FullSource | undefined>,
) {
	const found: FullSource[] = [];
	for (const file of files) {
		if (found.length === count) break;

		// oxlint-disable-next-line no-await-in-loop -- one at a time, so that the scan stops at the first reports it needs
		const picked = pinnableOf(await read(file));
		if (typeof picked !== 'string') found.push(picked);
	}

	return found;
}

/** Reads the reports of `directory`; another version of Ascendo or a broken file gives none. */
function readerOf(directory: string) {
	return async ({ name, id, timestampEnd }: ReportFile) => {
		const timestamp = name.slice(0, timestampEnd);
		const startedAt = parseTimestamp(timestamp);
		if (typeof startedAt === 'undefined') return;

		const report = await readJson(join(directory, name), FullSource);
		if (typeof report === 'undefined') return;
		if (report.id === id && report.startedAt === startedAt) {
			return { ...report, timestamp };
		}
	};
}

/** A report that another version of Ascendo wrote, or a broken one, fails the schema. */
export function pinnableOf<T extends FullSource>(report?: T) {
	if (typeof report === 'undefined') return 'unreadable';
	if (typeof report.stopped !== 'undefined') return 'stopped';
	return report.globs.length === 0 ? report : 'subset';
}
