import {
	type PinChange,
	type PinComparison,
	type SettingChange,
	CONDITIONS,
	lastMessage,
	type Condition,
	type FinishedRun,
	type InterruptedRun,
	type PinVerdict,
} from '@ascendo/reporter';
import { ascending, descending } from 'd3-array';
import type { DistributedPick, NonEmptyTuple, SetFieldType } from 'type-fest';

import { sameValue } from '#digest.ts';
import type { Pin, PinInputs } from '#pin/file.ts';
import {
	byRole,
	judgeAgainstPin,
	readingsOf,
	type JudgedCase,
	type ReadCase,
} from '#score/index.ts';
import { PARTS } from '#versions/index.ts';

/** A Run with the Sessions that it used. */
type ComparedRun = ComparedReply | InterruptedRun;
type ComparedReply = SetFieldType<
	DistributedPick<
		FinishedRun,
		'case' | 'condition' | 'attempt' | 'status' | 'score' | 'scoreUpper' | 'messages'
	>,
	'messages',
	Readonly<NonEmptyTuple<Pick<FinishedRun['messages'][number], 'id'>>>
>;

/** What a report compares with the Pin. */
export interface ComparedReport {
	readonly inputs: PinInputs;
	readonly cases: readonly ReadCase[];
	readonly runs: readonly ComparedRun[];
	/** The Runs support a Verdict. The comparison has none otherwise. */
	readonly isJudged: boolean;
}

/** Only a case whose definition matches the pin measures the same thing as its pinned runs. */
export function comparePin(pin: Pin, { inputs, cases, runs, isJudged }: ComparedReport) {
	const matched = matchedOf(pin.cases, inputs.definitions, cases);
	const fresh = newRunsOf(matched, runs);
	const judged = isJudged ? matched : [];
	const counted = new Set(matched.values().map(({ entry: { id } }) => id));

	return {
		report: pin.report,
		startedAt: pin.startedAt,
		changes: changesOf(pin, inputs),
		graders: Object.fromEntries(graderEntries(matched)),
		cases: Object.fromEntries(
			matched.values().map(({ reference: { id, plugin } }) => {
				const own = fresh.get(id);
				const counts = { baseline: 0, plugin: 0 };
				if (typeof own !== 'undefined') {
					for (const run of own) {
						if (run.status !== 'interrupted') ++counts[run.condition];
					}
				}
				return [id, { ...plugin, fresh: counts }];
			}),
		),
		changed: cases.reduce<string[]>((ids, { id }) => {
			if (!counted.has(id)) ids.push(id);
			return ids;
		}, []),
		baseline: pinVerdicts('baseline', judged, fresh),
		plugin: pinVerdicts('plugin', judged, fresh),
	} satisfies PinComparison;
}

/**
 * The Runs of each Case that did not end with a pinned Session. The pinned ones would confirm
 * themselves. An Attempt that resumed after a pinned reply gives a new Run to the Cases after that
 * reply. An edit of a skill that only these Cases use could otherwise never regress.
 */
function newRunsOf(matched: Iterable<MatchedCase>, runs: readonly ComparedRun[]) {
	const pinned = new Set<string>();
	for (const { reference } of matched) {
		for (const id of reference.sessions) pinned.add(id);
	}
	return Map.groupBy(
		runs.values().filter(run => {
			if (run.status === 'interrupted') return run.reason === 'prerequisite';

			const { id } = lastMessage(run);
			return !pinned.has(id);
		}),
		({ case: id }) => id,
	);
}

/** A case of the report with the pinned case whose definition it matches. */
interface MatchedCase {
	readonly entry: ReadCase;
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
	cases: readonly ReadCase[],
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

/** A Role whose Cases the Pin never measured in this Condition has no Verdict. */
function pinVerdicts(
	condition: Condition,
	matched: Iterable<MatchedCase>,
	fresh: ReadonlyMap<string, readonly ComparedRun[]>,
) {
	const measured: PinnedCase[] = [];
	for (const { entry, reference } of matched) {
		const { total, totalUpper, runs } = reference[condition];
		if (runs === 0) continue;

		const own = fresh.get(entry.id)?.filter(run => run.condition === condition) ?? [];
		measured.push({
			entry,
			role: entry.role,
			mean:
				typeof totalUpper === 'undefined'
					? total / runs
					: { score: total / runs, scoreUpper: totalUpper / runs },
			subject: readingsOf(entry.role, own),
		});
	}
	return byRole(measured)
		.map(([role, own]) => {
			const depth = comparedDepth(own.map(({ subject }) => subject.length));
			const excluded: string[] = [];
			const members: JudgedCase[] = [];
			for (const { entry, mean, subject } of own) {
				if (depth === 0 || subject.length < depth) {
					excluded.push(entry.id);
					continue;
				}

				// An Attempt that resumed is new for its later Cases only. The last Runs of two Cases thus share it.
				const last = subject.slice(-depth);
				members.push({ ...entry, subject: last, reference: last.map(() => mean) });
			}

			return Object.assign(judgeAgainstPin(role, members), {
				excluded,
			}) satisfies PinVerdict;
		})
		.toArray();
}

/** A Case that the Pin measured with its new Runs in one Condition. */
interface PinnedCase extends Pick<ReadCase, 'role'> {
	readonly entry: ReadCase;
	readonly mean: JudgedCase['reference'][number];
	readonly subject: JudgedCase['subject'];
}

/**
 * The number of new Runs that the comparison reads of each Case. Every Case needs the same number. The
 * one that reads the most Runs wins. A Case with fewer Runs is left out. The choice depends on no score.
 */
function comparedDepth(counts: number[]) {
	let depth = 0;
	let most = 0;
	for (const [index, count] of counts.sort(descending).entries()) {
		const runs = count * (index + 1);
		// On a tie, more Cases win.
		if (runs > 0 && runs >= most) {
			most = runs;
			depth = count;
		}
	}
	return depth;
}
