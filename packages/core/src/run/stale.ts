import { compareCodeUnits } from '#order.ts';

import { CONDITIONS, type Condition } from './condition.ts';
import type { Settings } from './settings.ts';

/** What a harness version makes of a run: its sessions and the votes of its judges. */
export const PARTS = ['run', 'judge'] as const;

export type Part = (typeof PARTS)[number];

/** The current version of the harness that runs the sessions and of the one that judges them. */
export interface HarnessVersions {
	readonly run: string;
	readonly judge: string;
}

/** The versions that ran the sessions of a run and cast its votes. Each one appears once in code unit order. */
export interface RunVersions {
	/** Also the versions that recorded the turns that the session continues. */
	readonly run: readonly string[];
	readonly judge: readonly string[];
}

/** The Version Mismatches of one condition. A Run has a Version Mismatch when another harness version made a part of it. */
export interface StaleRuns {
	readonly condition: Condition;
	readonly stale: number;
	readonly finished: number;
	/** The versions of the affected runs that are not the current ones. */
	readonly versions: RunVersions;
}

/** The versions checked for a Version Mismatch. */
interface VersionedRun {
	readonly condition: Condition;
	readonly versions: RunVersions;
}

/** One entry for each condition that has a Version Mismatch. */
export function staleRunsOf(runs: Iterable<VersionedRun>, current: HarnessVersions) {
	const counts = {
		baseline: { finished: 0, stale: 0, versions: new VersionCollector() },
		plugin: { finished: 0, stale: 0, versions: new VersionCollector() },
	};
	for (const { condition, versions } of runs) {
		const count = counts[condition];
		++count.finished;
		if (isStale(versions, current)) {
			++count.stale;
			count.versions.add(versions);
		}
	}

	return CONDITIONS.reduce<StaleRuns[]>((found, condition) => {
		const { finished, stale, versions } = counts[condition];
		if (stale > 0) {
			found.push({
				condition,
				stale,
				finished,
				versions: othersOf(versions.collect(), current),
			});
		}
		return found;
	}, []);
}

export function isStale({ run, judge }: RunVersions, current: HarnessVersions) {
	return (
		run.some(version => version !== current.run) ||
		judge.some(version => version !== current.judge)
	);
}

function othersOf({ run, judge }: RunVersions, current: HarnessVersions) {
	return {
		run: run.filter(version => version !== current.run),
		judge: judge.filter(version => version !== current.judge),
	} satisfies RunVersions;
}

export function mergeRunVersions(...versions: readonly RunVersions[]) {
	const collector = new VersionCollector();
	for (const own of versions) collector.add(own);

	return collector.collect();
}

/** Collects the versions of runs without a copy of any list. */
export class VersionCollector {
	readonly #run = new Set<string>();
	readonly #judge = new Set<string>();

	add({ run, judge }: RunVersions) {
		for (const version of run) this.#run.add(version);

		for (const version of judge) this.#judge.add(version);
	}

	/** Each version once in code unit order. */
	collect() {
		return {
			run: sortVersions(this.#run),
			judge: sortVersions(this.#judge),
		} satisfies RunVersions;
	}
}

export function sortVersions(versions: ReadonlySet<string>) {
	return [...versions].sort(compareCodeUnits);
}

/** The sentence of a warning about affected runs as every reporter shows it. */
export function staleText(
	{ condition, stale, finished, versions }: StaleRuns,
	{ settings, versions: current }: Staleness,
) {
	const parts: string[] = [];
	for (const part of PARTS) {
		const others = versions[part];
		if (others.length > 0) {
			const { harness } = settings[part];
			const versions = others.map(version => `\`${version}\``).join(', ');
			parts.push(
				`${partLabel(part)} of \`${harness}\` ${versions}, now \`${current[part]}\``,
			);
		}
	}
	return `${stale} of ${finished} ${condition} runs have a Version Mismatch (${parts.join('; ')}).`;
}

export function partLabel(part: Part) {
	switch (part) {
		case 'run':
			return 'sessions';
		case 'judge':
			return 'votes';
	}
}

/** The current versions of a report and the harnesses that have them. */
interface Staleness {
	readonly settings: Pick<Settings, 'run' | 'judge'>;
	readonly versions: HarnessVersions;
}
