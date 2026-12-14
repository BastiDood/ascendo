import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';
import { ifExists, readJson } from '#run/files.ts';
import type { Mode } from '#run/mode.ts';
import { shortReportId } from '#run/report-id.ts';
import { roleLabel, ROLES } from '#run/role.ts';
import { VERDICTS } from '#run/score/index.ts';
import { REPORT_VERSION } from '#run/version.ts';

import type { PinSource, SourceCase } from './compare.ts';
import { PinInputs, PinTally, PluginDetails } from './file.ts';

/** How many complete `full` reports a rejection lists to pick from. */
const RECENT = 5;

/**
 * `<startedAt>-<mode>-<id>.json` as `writeReport` names it, so that a scan reads no `lite` report.
 */
const REPORT_FILE = /-(?<mode>lite|full)-(?<id>[0-9a-f]{32})\.json$/v;

// A report summarizes more of each condition than its tally.
const ReportCondition = z.object({ summary: z.object(PinTally.shape) });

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
		cases: z.array(
			z.object({
				id: z.string(),
				role: z.enum(ROLES),
				baseline: ReportCondition,
				plugin: z.object({
					summary: z.object({
						...PinTally.shape,
						passes: PluginDetails.shape.passes,
						finished: PluginDetails.shape.finished,
					}),
				}),
				triggers: PluginDetails.shape.triggers,
			}),
		),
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
			sourced.push({
				id,
				role,
				definition: definition.digest,
				baseline: baseline.summary,
				plugin: { runs, total, details: { passes, finished, triggers } },
				observed: observations,
			});
		}
		return { ...report, cases: sourced };
	});
export type FullSource = z.infer<typeof FullSource>;

/** No report could be pinned. */
interface NoReport {
	readonly reason: 'none';
}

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

export type Rejection = NoReport | RefusedReport | AmbiguousPrefix;

/** Why a harness has no report to pin and its newest reports that could be pinned. */
interface Rejected {
	readonly rejection: Rejection;
	readonly recent: readonly FullSource[];
}

export interface RejectedHarness extends Rejected {
	readonly harness: string;
}

/** No harness has a report to pin. */
export class PinSourceError extends AscendoError {
	override readonly name = 'PinSourceError';
	readonly rejections: readonly Pick<RejectedHarness, 'harness' | 'rejection'>[];

	constructor(rejected: readonly RejectedHarness[]) {
		super(
			rejected.length === 0
				? reasonText({ reason: 'none' })
				: rejected.map(entry => rejectedText(entry)).join('\n'),
		);
		this.rejections = rejected.map(({ harness, rejection }) => ({ harness, rejection }));
	}
}

function rejectedText({ harness, rejection, recent }: RejectedHarness) {
	return [`${harness}: ${reasonText(rejection)}`, ...recentLines(recent)].join('\n');
}

function reasonText(rejection: Rejection) {
	switch (rejection.reason) {
		case 'none':
			return 'No complete full report of the whole suite to pin. Run asc run full without globs first.';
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
	readonly mode: Mode;
	readonly id: string;
}

/**
 * The report to pin: the one whose ID starts with `prefix`, or else the newest complete `full`
 * report of the whole suite. The files are read one at a time, newest first, so that the common case reads one file;
 * only a rejection reads on to list the reports that could be pinned.
 */
export async function chooseReport(directory: string, prefix?: string) {
	const files = reportFilesOf((await ifExists(async () => await readdir(directory))) ?? []);
	const full = files.filter(({ mode }) => mode === 'full');
	const read = readerOf(directory);
	if (typeof prefix === 'undefined') {
		const [newest] = await pinnableReports(full, 1, read);
		return typeof newest === 'undefined'
			? ({ rejection: { reason: 'none' }, recent: [] } satisfies Rejected)
			: sourceOf(newest);
	}

	const named = pickFile(files, prefix);
	const others = full.filter(file => file !== named);
	if ('reason' in named) {
		const recent =
			named.reason === 'ambiguous' ? [] : await pinnableReports(others, RECENT, read);
		return { rejection: named, recent } satisfies Rejected;
	}

	const picked = pinnableOf(await read(named.name));
	return typeof picked === 'string'
		? ({
				rejection: { reason: picked, prefix },
				recent: await pinnableReports(others, RECENT, read),
			} satisfies Rejected)
		: sourceOf(picked);
}

/** The report files among `names`, newest first. The order holds because each name starts with `startedAt`. */
export function reportFilesOf(names: readonly string[]) {
	const files = names.reduce<ReportFile[]>((found, name) => {
		const match = REPORT_FILE.exec(name);
		const groups = match?.groups;
		if (typeof groups === 'undefined') return found;

		const { mode, id } = groups;
		if (typeof mode === 'undefined' || typeof id === 'undefined') return found;

		const fileMode = modeOf(mode);
		if (typeof fileMode !== 'undefined') found.push({ name, mode: fileMode, id });
		return found;
	}, []);
	return files.sort(({ name: a }, { name: b }) => compareCodeUnits(b, a));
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
	const named = files.filter(({ id }) => id.startsWith(prefix.toLowerCase()));
	const [only, ...others] = named;
	if (typeof only === 'undefined') return { reason: 'unknown', prefix } satisfies Rejection;
	if (others.length > 0) {
		const matches = named.map(({ id }) => id);
		return { reason: 'ambiguous', prefix, matches } satisfies Rejection;
	}
	return only.mode === 'lite' ? ({ reason: 'lite', prefix } satisfies Rejection) : only;
}

/** Up to `count` reports that can be pinned, newest first; `read` gives the report of a file name. */
export async function pinnableReports(
	files: readonly ReportFile[],
	count: number,
	read: (name: string) => Promise<FullSource | undefined>,
) {
	const found: FullSource[] = [];
	for (const file of files) {
		if (found.length === count) break;

		// oxlint-disable-next-line no-await-in-loop -- one at a time, so that the scan stops at the first reports it needs
		const picked = pinnableOf(await read(file.name));
		if (typeof picked !== 'string') found.push(picked);
	}
	return found;
}

/** Reads the reports of `directory`; another version of Ascendo or a broken file gives none. */
function readerOf(directory: string) {
	return async (name: string) => await readJson(join(directory, name), FullSource);
}

/** A report that another version of Ascendo wrote, or a broken one, fails the schema. */
export function pinnableOf(report: FullSource | undefined) {
	if (typeof report === 'undefined') return 'unreadable';
	if (typeof report.stopped !== 'undefined') return 'stopped';
	return report.globs.length === 0 ? report : 'subset';
}

function sourceOf({ id, startedAt, inputs, cases }: FullSource) {
	return { id, startedAt, inputs, cases } satisfies PinSource;
}
