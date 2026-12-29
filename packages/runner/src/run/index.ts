import { availableParallelism } from 'node:os';
import { basename, join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import { CONDITIONS } from '@ascendo/reporter';

import { writeReport } from '#reports/file.ts';
import { scheduledCases } from '#schedule/index.ts';
import { limitsOf } from '#schedule/limits.ts';
import { limitedRoles } from '#score/index.ts';
import { prepareSuite } from '#suite/index.ts';
import { TemporaryDirectory } from '#temporary.ts';

import type { EvaluationOptions, HarnessReport, RunOptions } from './contract.ts';
import { StartStates } from './conversation/starts.ts';
import { HarnessRun } from './harness.ts';
import { preparePins } from './prepare-pin/index.ts';
import { createReportId } from './report-id.ts';
import { buildReport } from './report/index.ts';
import { SlotQueue } from './slots.ts';

export type EvaluationResult = Awaited<ReturnType<typeof evaluate>>;

/**
 * Runs the selected cases on every harness of `+config.ts`, side by side on one scheduler. Returns the
 * report of each. A suite without cases has none.
 */
export async function evaluate(
	{ startedAt, root, suite, source, mode, globs, env, refresh, signal }: EvaluationOptions,
	onEvent: RunOptions['onEvent'],
) {
	await using resources = new AsyncDisposableStack();
	const { path: directory } = resources.use(await TemporaryDirectory.forProject(root, resources));
	const { config, cases, harnesses, sources } = await prepareSuite(
		{ root, suite, source },
		globs,
		directory,
	);
	if (cases.length === 0) return [];

	const failure = new AbortController();
	const shared = {
		root,
		cases: scheduledCases(cases),
		env,
		directory,
		starts: new StartStates(join(directory, '+workspaces')),
		sessions: new SlotQueue(config.concurrency),
		checks: new SlotQueue(availableParallelism()),
		refreshed: new Set(
			CONDITIONS.filter(condition => refresh === 'all' || refresh === condition),
		),
		limits: limitsOf(mode, config.maxRuns),
		preparePin: preparePins(root, sources),
		signal,
		failure,
	};

	if (mode === 'full') {
		for (const role of limitedRoles(shared.cases, config.maxRuns)) {
			const claim = role === 'target' ? 'IMPROVED for Targets' : 'SUSTAINED for Canaries';
			onEvent({
				type: 'limit',
				message: `At \`maxRuns\` = ${config.maxRuns}, even a perfect Plugin against zero credit on every requested Baseline cannot establish ${claim}. Add Root Cases or raise \`maxRuns\`.`,
			});
		}
	}

	// Every harness reads its pin before any session runs, so that a broken pin costs nothing.
	const started = await settleAll(
		harnesses.map(async prepared => await HarnessRun.start(shared, prepared)),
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
			const { harness, settings } = each.prepared;
			const runs = await each.run({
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
				stopped: each.stopped,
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
