import { compareCodeUnits } from '@ascendo/adapter/order';
import type { HarnessVersions, RunVersions, StaleRuns } from '@ascendo/reporter';

import { CONDITIONS, type Condition } from './condition.ts';

export {
	PARTS,
	type Part,
	type HarnessVersions,
	type RunVersions,
	type StaleRuns,
} from '@ascendo/reporter';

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

/** A session of another system names it, such as `0.3.340 on darwin`. It thus counts as another version. */
export function versionsOn(
	[own, ...others]: readonly [string, ...string[]],
	platform: string,
	current: string = process.platform,
) {
	const named = platform === current ? own : `${own} on ${platform}`;
	return [named, ...others] satisfies [string, ...string[]];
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
	return versions.values().toArray().sort(compareCodeUnits);
}

export { partLabel, staleText } from '@ascendo/reporter';
