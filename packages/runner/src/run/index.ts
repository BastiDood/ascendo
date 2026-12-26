import { availableParallelism } from 'node:os';
import { basename, join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import { CONDITIONS } from '@ascendo/reporter';

import { writeReport } from '#reports/file.ts';
import { prepareSuite } from '#suite/index.ts';
import { TemporaryDirectory } from '#temporary.ts';

import type { EvaluationOptions, HarnessReport, RunOptions } from './contract.ts';
import { StartStates } from './conversation/starts.ts';
import { HarnessRun } from './harness.ts';
import { maxRunsOf } from './mode.ts';
import { preparePins } from './prepare-pin/index.ts';
import { createReportId } from './report-id.ts';
import { buildReport } from './report/index.ts';
import { Scheduler } from './schedule.ts';
import { stopOf } from './stop.ts';

export type EvaluationResult = Awaited<ReturnType<typeof evaluate>>;

/**
 * Runs the suite on each harness of `+config.ts` that runs a selected case, side by side on one
 * scheduler. Returns the report of each.
 */
export async function evaluate(
	{ startedAt, root, suite, source, mode, globs, env, refresh, signal }: EvaluationOptions,
	onEvent: RunOptions['onEvent'],
) {
	await using resources = new AsyncDisposableStack();
	const { path: directory } = resources.use(await TemporaryDirectory.forProject(root, resources));
	const { config, harnesses, sources } = await prepareSuite(
		{ root, suite, source },
		globs,
		directory,
	);
	const maxRuns = maxRunsOf(mode, config.maxRuns);
	const failure = new AbortController();
	const shared = {
		root,
		env,
		directory,
		starts: new StartStates(join(directory, '+workspaces')),
		scheduler: new Scheduler(config.concurrency),
		checks: new Scheduler(availableParallelism()),
		refreshed: new Set(
			CONDITIONS.filter(condition => refresh === 'all' || refresh === condition),
		),
		maxRuns,
		preparePin: preparePins(root, sources),
		signal,
		failure,
	};

	// Every harness reads its pin before any session runs, so that a broken pin costs nothing.
	const started = await settleAll(
		harnesses.reduce<Promise<HarnessRun>[]>((starting, prepared) => {
			if (prepared.cases.length > 0) starting.push(HarnessRun.start(shared, prepared));
			return starting;
		}, []),
	);
	for (const {
		pin: { conflict },
	} of started) {
		if (typeof conflict !== 'undefined') onEvent({ type: 'conflict', conflict });
	}

	// The reports of every harness share the ID. Each may be pinned independently.
	const id = createReportId();
	let total = 0;
	let finished = 0;
	return await settleAll(
		started.map(async (each): Promise<HarnessReport> => {
			const { harness, settings, cases } = each.prepared;
			const { runs, waves } = await each.run({
				onPlanned(count) {
					total += count;
					onEvent({
						type: 'planned',
						progress: { finished, total, harness: harness.id },
					});
				},
				onFinished(run) {
					onEvent({
						type: 'finished',
						run,
						progress: { finished: ++finished, total, harness: harness.id },
					});
				},
			});

			const { inputs, pinned, conflict } = each.pin;
			const report = buildReport({
				id,
				suite: basename(suite),
				globs,
				startedAt,
				mode,
				settings,
				versions: each.versions,
				cases,
				runs,
				conversations: each.conversations,
				waves,
				maxRuns,
				stopped: stopOf(signal.aborted, each.stopped),
				cost: each.cost,
				inputs,
				pinned,
				pinConflict: conflict,
			});
			const file = await writeReport(root, harness.id, report);
			return { harness: harness.id, file, report };
		}),
	);
}
