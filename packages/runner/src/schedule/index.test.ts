import { setImmediate } from 'node:timers/promises';

import { CONDITIONS, progressOf, type Condition, type InterruptedRun } from '@ascendo/reporter';
import { assert, describe, expect, test } from 'vitest';

import { judgedCases, judgeRoles, type ReadRun } from '#score/index.ts';

import { schedule, type ScheduledCase, type ScheduledConversation } from './index.ts';
import { limitsOf } from './limits.ts';

describe(schedule, () => {
	test('requests the First Wave together and then only the next Attempt', async () => {
		expect.assertions(2);
		const suite = suiteOf(canary('refund'));
		const runs = await schedule({ ...suite, limits: limitsOf('full', 4) });
		expect(runs).toHaveLength(4);
		expect(suite.started).toStrictEqual(['refund plugin', 'refund plugin']);
	});

	test.for([
		['lite', 1],
		['full', 3],
	] as const)(
		'`%s` stops perfect Canaries after %i Attempts without a Baseline',
		async ([mode, attempts]) => {
			expect.assertions(2);
			const suite = suiteOf(
				...Array.from({ length: 37 }, (_, index) => canary(String(index))),
			);
			const runs = await schedule({ ...suite, limits: limitsOf(mode, 5) });
			expect(runs).toHaveLength(37 * attempts);
			expect(runs.every(run => run.condition === 'plugin')).toBe(true);
		},
	);

	test('a Role goes on while a conversation of the other one still runs', async () => {
		expect.assertions(1);
		const slow = Promise.withResolvers<unknown>();
		const suite = suiteOf(canary('slow', { until: slow.promise }), target('quick'));
		const finished = schedule({ ...suite, limits: limitsOf('full', 4) });
		await settled();
		expect(suite.started.filter(name => name === 'quick plugin')).toHaveLength(2);
		slow.resolve(null);
		await finished;
	});

	test('an unavoidable comparison starts the Baselines before the other Plugin Runs end', async () => {
		expect.assertions(1);
		const slow = Promise.withResolvers<null>();
		const suite = suiteOf(
			canary('broken', { score: 0 }),
			canary('slow', {
				needsBaseline: true,
				until: slow.promise,
				waitForBaseline: slow.promise,
			}),
		);
		const finished = schedule({ ...suite, limits: limitsOf('full', 3) });
		await settled();
		expect(suite.started).toStrictEqual([
			'broken plugin',
			'slow baseline',
			'slow plugin',
			'broken baseline',
		]);
		slow.resolve(null);
		await finished;
	});

	test('partial credit can sustain the Role without waiting for optional Baselines', async () => {
		expect.assertions(2);
		const slow = Promise.withResolvers<null>();
		const suite = suiteOf(
			canary('partial', { score: 0.5 }),
			canary('pending', { until: slow.promise }),
			...Array.from({ length: 18 }, (_, i) => canary(String(i))),
		);
		const finished = schedule({ ...suite, limits: limitsOf('full', 5) });
		await settled();
		expect(suite.started).toHaveLength(20);
		slow.resolve(null);
		const runs = await finished;
		expect(runs).toHaveLength(60);
	});

	test('a perfect Baseline can prove a loss within the margin at the limit', async () => {
		expect.assertions(2);
		const suite = suiteOf(
			...Array.from({ length: 60 }, (_, i) =>
				canary(String(i), { score: 0.96, baseline: [1, 1, 1] }),
			),
		);
		const runs = await schedule({ ...suite, limits: limitsOf('full', 3) });
		expect(runs).toHaveLength(360);
		expect(judgeRoles(judgedCases(suite.cases, runs), 3, 3)).toMatchObject([
			{ verdict: 'REGRESSED', withinMargin: true },
		]);
	});

	test('an interrupted Run holds back its own Role only', async () => {
		expect.assertions(1);
		const suite = suiteOf(canary('cut', { score: null }), target('refund'));
		await schedule({ ...suite, limits: limitsOf('full', 4) });
		expect(suite.started.filter(name => name.endsWith('plugin'))).toStrictEqual([
			'cut plugin',
			'refund plugin',
			'refund plugin',
		]);
	});

	test.for([
		{ score: 1, baseline: [1, 1, 0.5], others: 10 },
		{ score: 0.5, baseline: [0, 0, 0], others: 11 },
	])(
		'a late required Baseline can settle the First Wave with Plugin credit $score',
		async ({ score, baseline, others }) => {
			expect.assertions(3);
			const ready = Promise.withResolvers<null>();
			const suite = suiteOf(
				canary('required', {
					needsBaseline: true,
					baseline,
					waitForBaseline: ready.promise,
				}),
				canary('other', { score }),
				...Array.from({ length: others }, (_, index) => canary(String(index))),
			);
			const finished = schedule({ ...suite, limits: limitsOf('full', 5) });
			await settled();
			expect(suite.started).toHaveLength(suite.cases.length + 1);
			ready.resolve(null);
			const runs = await finished;
			expect(runs.filter(run => run.condition === 'plugin')).toHaveLength(
				suite.cases.length * 3,
			);
			expect(runs.filter(run => run.condition === 'baseline')).toHaveLength(3);
		},
	);

	test('asks for nothing after it aborts', async () => {
		expect.assertions(1);
		const suite = suiteOf(canary('refund'));
		const runs = await schedule({
			...suite,
			limits: limitsOf('full', 4),
			signal: AbortSignal.abort(),
		});
		expect(runs).toStrictEqual([]);
	});

	test('a new Attempt checks whether it still needs optional Baselines', async () => {
		expect.assertions(2);
		const suite = suiteOf(
			...Array.from({ length: 12 }, (_, i) =>
				canary(String(i), { score: 0.99, baseline: [1, 1, 1, 1] }),
			),
		);
		const runs = await schedule({ ...suite, limits: limitsOf('full', 5) });
		expect(runs.filter(run => run.condition === 'baseline')).toHaveLength(36);
		expect(judgeRoles(judgedCases(suite.cases, runs), 3, 5)).toMatchObject([
			{ verdict: 'SUSTAINED', attempts: 4 },
		]);
	});

	test.for([
		{ delay: 'canary', count: 20, attempts: 3, baselines: 68, verdict: 'SUSTAINED' },
		{ delay: 'target', count: 20, attempts: 3, baselines: 68, verdict: 'SUSTAINED' },
		{ delay: 'required', count: 13, attempts: 0, baselines: 47, verdict: 'INCONCLUSIVE' },
		{ delay: 'replacement', count: 10, attempts: 4, baselines: 38, verdict: 'SUSTAINED' },
	] as const)(
		'shared Conversation demand with a delayed $delay request',
		async ({ delay, count, attempts, baselines, verdict }) => {
			expect.assertions(2);
			const { runs, verdicts } = await replaceShared(delay, count);
			expect(verdicts[1]).toMatchObject({ verdict, attempts });
			expect(runs.filter(run => run.condition === 'baseline')).toHaveLength(baselines);
		},
	);

	test('a deferred Canary Baseline at the limit is interrupted instead of skipped', async () => {
		expect.assertions(5);
		const { runs, deferred, verdicts, plannedBeforeStop } = await stopShared();
		// Both Canaries need three Baselines before the busy Conversation can accept its own.
		expect(plannedBeforeStop).toStrictEqual([18, 6]);
		expect(deferred).toStrictEqual(
			Array.from({ length: 3 }, (_, index) => ({
				case: '0',
				condition: 'baseline',
				attempt: index + 1,
				status: 'interrupted',
				reason: 'stopped',
			})),
		);
		expect(runs.filter(run => run.status === 'interrupted')).toStrictEqual(deferred);
		const [, result] = verdicts;
		assert(typeof result !== 'undefined');
		expect(result).not.toHaveProperty('insufficientCases');
		expect(
			progressOf({ mode: 'full', attemptLimit: 3, settings: { maxRuns: 3 } }, result),
		).toBe('stopped');
	});
});

/** A Target's fourth Attempt replaces the shared Canary's earlier half credit. */
async function replaceShared(
	delay: 'target' | 'canary' | 'required' | 'replacement',
	size: number,
) {
	const ready = Promise.withResolvers<null>();
	const others = Array.from({ length: size - 2 }, (_, i) => canary(String(i)));
	let separate = canary('perfect');
	if (delay === 'required') {
		// The interrupted Plugin Run must not hide the pending required Baseline.
		separate = canary('cut', {
			score: null,
			needsBaseline: true,
			baseline: [1, 1, 1],
			waitForBaseline: ready.promise,
		});
	} else if (delay !== 'replacement') {
		separate = canary('half', {
			score: 0.5,
			until: delay === 'canary' ? ready.promise : Promise.resolve(null),
		});
	}

	const suite = suiteOf(target('other'), separate, ...others);
	const cases = [...suite.cases, target('root'), canary('shared', { root: 'root' })];

	for (const condition of CONDITIONS) {
		suite.conversations.push({
			condition,
			cases: ['root', 'shared'],
			async run({ runs }) {
				const count = runs.get('root') ?? 0;

				switch (condition) {
					case 'baseline':
						if (delay === 'target') await ready.promise;
						break;
					case 'plugin':
						if (count === 4 && delay === 'replacement') await ready.promise;
				}
				return ['root', 'shared'].flatMap(id =>
					Array.from({ length: runs.get(id) ?? 0 }, (_, i): ReadRun => ({
						case: id,
						condition,
						attempt: i + 1,
						status: 'completed',
						score: id === 'shared' && (condition === 'baseline' || count > 3) ? 1 : 0.5,
					})),
				);
			},
		});
	}

	const finished = schedule({ ...suite, cases, limits: limitsOf('full', 4) });
	await settled();
	ready.resolve(null);
	const runs = await finished;
	const verdicts = judgeRoles(judgedCases(cases, runs), 3, 4);
	return { runs, verdicts };
}

/** Keep one Conversation busy with a Target until the other Canaries have triggered catch-up. */
async function stopShared() {
	const maxRuns = 3;
	const controller = new AbortController();
	const busy = Promise.withResolvers<null>();
	const release = Promise.withResolvers<null>();
	const deferred: InterruptedRun[] = [];
	const planned: number[] = [];
	const cases = [
		target('root'),
		target('other'),
		...Array.from({ length: 2 }, (_, i) =>
			canary(String(i), { root: i === 0 ? 'root' : String(i) }),
		),
	];
	const groups = Map.groupBy(cases, ({ root }) => root);
	const conversations = groups
		.entries()
		.flatMap(([root, members]) =>
			CONDITIONS.map((side): ScheduledConversation<ReadRun> => ({
				condition: side,
				cases: members.map(({ id }) => id),
				async run({ runs }) {
					switch (root) {
						case 'root':
							if (side === 'baseline' && runs.get(root) === maxRuns) {
								busy.resolve(null);
								await release.promise;
							}
							break;
						case '1':
							if (side === 'plugin') await busy.promise;
					}
					return members.flatMap(({ id, role }) =>
						Array.from({ length: runs.get(id) ?? 0 }, (_, index): ReadRun => {
							const attempt = index + 1;
							let score = Number(side === 'plugin');
							if (role === 'canary') {
								if (side === 'plugin') score = Number(attempt < maxRuns);
								else score = id === '0' && attempt === 3 ? 0.5 : 1;
							}
							return {
								case: id,
								condition: side,
								attempt,
								status: 'completed',
								score,
							};
						}),
					);
				},
			})),
		)
		.toArray();
	const finished = schedule({
		cases,
		conversations,
		limits: limitsOf('full', maxRuns),
		signal: controller.signal,
		onPlanned(count) {
			planned.push(count);
		},
		onDeferredStop(run) {
			deferred.push(run);
		},
	});
	await busy.promise;
	await settled();
	const plannedBeforeStop = [...planned];
	controller.abort();
	release.resolve(null);
	const runs = await finished;
	return {
		runs,
		deferred,
		plannedBeforeStop,
		verdicts: judgeRoles(judgedCases(cases, runs), 3, maxRuns),
	};
}

/** Each Case is a conversation of its own. `started` lists every step that one takes. */
function suiteOf(...cases: readonly Subject[]) {
	const started: string[] = [];
	return { cases, started, conversations: [...conversationsOf()] };

	function* conversationsOf() {
		for (const subject of cases) {
			yield conversationOf(subject, 'baseline');
			yield conversationOf(subject, 'plugin');
		}
	}

	function conversationOf(
		{ id, score, until, baseline, waitForBaseline }: Subject,
		condition: Condition,
	): ScheduledConversation<ReadRun> {
		return {
			condition,
			cases: [id],
			async run({ runs }) {
				started.push(`${id} ${condition}`);
				const ready = condition === 'plugin' ? until : waitForBaseline;
				await ready;
				return Array.from({ length: runs.get(id) ?? 0 }, (_, index): ReadRun => {
					const run = { case: id, condition, attempt: index + 1 };
					const credit = condition === 'baseline' ? (baseline?.[index] ?? score) : score;
					return credit === null
						? { ...run, status: 'interrupted', reason: 'stopped' }
						: { ...run, status: 'completed', score: credit };
				});
			},
		};
	}
}

function target(id: string): Subject {
	return { ...canary(id, { score: 0.5 }), role: 'target' };
}

function canary(id: string, own: Partial<Subject> = {}): Subject {
	return { id, root: id, role: 'canary', needsBaseline: false, score: 1, ...own };
}

/** Everything that waits for no conversation has run. */
async function settled() {
	for (let turn = 0; turn < 20; ++turn) {
		// oxlint-disable-next-line no-await-in-loop -- each turn can start the next one
		await setImmediate();
	}
}

interface Subject extends ScheduledCase {
	/** Null for a Run without a result. */
	readonly score: number | null;
	readonly until?: Promise<unknown>;
	readonly waitForBaseline?: Promise<null>;
	readonly baseline?: readonly number[];
}
