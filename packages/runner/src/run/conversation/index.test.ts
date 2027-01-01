import { setImmediate } from 'node:timers/promises';

import type { NonEmptyTuple } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { codeDigests, judgeDigests } from '#grading/index.ts';
import type { StoredReply } from '#store/index.ts';
import { ResumeData } from '#store/resume.ts';
import { caseOf, checkOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';
import type { Case } from '#suite/discover/index.ts';
import type { PlannedMessage } from '#suite/index.ts';

import { InvalidVoteError } from './grade/index.ts';
import { Conversation, type ConversationParts } from './index.ts';

const LIMIT = 12;
const PASSED = { kind: 'assertion' as const, rationale: '', value: true } as const;
const FAILED = { kind: 'assertion' as const, rationale: '', value: false } as const;
const { signal: NEVER } = new AbortController();

const GATE = checkOf('gate.ts', { blockOnFailure: true });
const ASK = caseOf({ id: 'ask', role: 'canary', graders: [GATE, checkOf('tone.ts')] });
const YES = caseOf({ id: 'yes', after: ASK });
const NO = caseOf({ id: 'no', after: ASK });
const GRADERS = {
	codeDigests: codeDigests(
		async (_, { id }) => await Promise.resolve({ digest: `source of ${id}`, external: [] }),
	),
	judgeDigests: judgeDigests({ harness: 'stub', runtime: 'stub', settings: {} }),
};
const DIGESTS = new Map(
	await Promise.all(
		ASK.graders.map(async named => {
			const { digest } = await GRADERS.codeDigests.get(ASK).get(named);
			return [named.id, digest] as const;
		}),
	),
);
/** No stub reads it. */
const RESUME = new ResumeData('resume', {
	invocation: 'run',
	version: '1',
	id: 'thread',
	places: [],
	carried: { usage: new Map<string, never>() },
});

describe(Conversation, () => {
	test('follow-ups need every Blocking Grader while the Run waits for all grades', async () => {
		expect.assertions(5);
		const gate: PromiseWithResolvers<void> = Promise.withResolvers();
		const second: PromiseWithResolvers<void> = Promise.withResolvers();
		const tone: PromiseWithResolvers<void> = Promise.withResolvers();
		const ask = caseOf({
			id: 'ask',
			graders: [GATE, checkOf('second.ts', { blockOnFailure: true }), checkOf('tone.ts')],
		});
		const suite = new StubSuite(
			[ask, caseOf({ id: 'yes', after: ask }), caseOf({ id: 'no', after: ask })],
			{
				wait: new Map([
					['gate.ts', gate.promise],
					['second.ts', second.promise],
					['tone.ts', tone.promise],
				]),
			},
		);
		const pending = suite.run({ yes: 1, no: 1, ask: 1 });
		await setImmediate();
		expect(suite.graded.sort()).toStrictEqual(['gate.ts', 'second.ts', 'tone.ts']);
		expect(suite.sent).toStrictEqual(['ask']);
		gate.resolve();
		await setImmediate();
		expect(suite.sent).toStrictEqual(['ask']);
		second.resolve();
		await setImmediate();
		expect(suite.sent.sort()).toStrictEqual(['ask', 'no', 'yes']);
		tone.resolve();
		const runs = await pending;
		const parent = runs.find(({ case: id }) => id === 'ask');
		expect(parent?.graders).toHaveLength(3);
	});

	test('a stored independent score cannot delay a missing Blocking Grader', async () => {
		expect.assertions(3);
		const read: PromiseWithResolvers<void> = Promise.withResolvers();
		const suite = new StubSuite([ASK, YES], {
			stored: [replyOf('old', { scores: ['tone.ts'] })],
			read: read.promise,
		});
		const pending = suite.run({ ask: 1, yes: 1 });
		await setImmediate();
		expect(suite.graded).toContain('gate.ts');
		expect(suite.sent).toStrictEqual(['yes']);
		read.resolve();
		const runs = await pending;
		expect(runs).toHaveLength(2);
	});

	test('a prerequisite releases its follow-up before its Evidence closes', async () => {
		expect.assertions(2);
		const cleanup: PromiseWithResolvers<void> = Promise.withResolvers();
		const suite = new StubSuite([ASK, YES], { cleanup: cleanup.promise });
		const pending = suite.run({ yes: 1 });
		await setImmediate();
		expect(suite.sent).toStrictEqual(['ask', 'yes']);
		cleanup.resolve();
		await expect(pending).resolves.toHaveLength(1);
	});

	test('failed prerequisite cleanup prevents a Blocked record', async () => {
		expect.assertions(2);
		const cleanup: PromiseWithResolvers<void> = Promise.withResolvers();
		const suite = new StubSuite([ASK, YES], { failing: ['gate.ts'], cleanup: cleanup.promise });
		const pending = suite.run({ yes: 1 });
		await setImmediate();
		const failure = new Error('Evidence cleanup failed.');
		cleanup.reject(failure);
		await expect(pending).rejects.toBe(failure);
		expect(suite.blocked).toStrictEqual([]);
	});

	test('one Attempt sends the first message once for every Case that follows it', async () => {
		expect.assertions(2);
		const suite = new StubSuite([ASK, YES, NO]);
		const runs = await suite.run({ ask: 1, yes: 1, no: 1 });
		expect(suite.sent.sort()).toStrictEqual(['ask', 'no', 'yes']);
		const { size } = new Set(runs.map(({ messages: [first] }) => first.id));
		expect(size).toBe(1);
	});

	test('sends only the messages that lead to a wanted Case', async () => {
		expect.assertions(3);
		const suite = new StubSuite([ASK, YES, NO]);
		await suite.run({ yes: 2 });
		expect(suite.sent.sort()).toStrictEqual(['ask', 'ask', 'yes', 'yes']);
		expect(suite.graded).not.toContain('tone.ts');
		// The other Role reads the same Attempts.
		await suite.run({ yes: 2, ask: 2 });
		expect(suite.sent).toHaveLength(4);
	});

	test('a failed Blocking Grader ends the Attempt for every Case after it', async () => {
		expect.assertions(4);
		const suite = new StubSuite([ASK, YES, NO], { failing: ['gate.ts'] });
		const runs = await suite.run({ ask: 1, yes: 1, no: 1 });
		expect(suite.sent).toStrictEqual(['ask']);
		expect(suite.graded.sort()).toStrictEqual(['gate.ts', 'tone.ts']);
		expect(runs.map(({ case: id, status }) => [id, status])).toStrictEqual([
			['yes', 'blocked'],
			['no', 'blocked'],
			['ask', 'completed'],
		]);
		expect(new Set(suite.blocked)).toStrictEqual(new Set([1, 2]));
	});

	test.for([
		{ blockOnFailure: true, expected: ['interrupted', 'interrupted'] },
		{ blockOnFailure: false, expected: ['completed', 'completed'] },
	])(
		'an exhausted Vote respects `blockOnFailure` set to $blockOnFailure',
		async ({ blockOnFailure, expected }) => {
			expect.assertions(4);
			const ask = caseOf({ id: 'ask', judges: [judgeOf('answer.md', { blockOnFailure })] });
			const suite = new StubSuite([
				ask,
				caseOf({ id: 'yes', after: ask }),
				caseOf({ id: 'no', after: ask }),
			]);
			const runs = await suite.records({ ask: 1, yes: 1, no: 1 });
			expect(runs.find(({ case: id }) => id === 'ask')).toMatchObject({
				status: 'interrupted',
				reason: 'vote-error',
				voteError: { judge: 'answer.md', vote: 1, retry: 1, reason: 'missing_output' },
			});
			expect(
				runs.filter(({ case: id }) => id !== 'ask').map(({ status }) => status),
			).toStrictEqual(expected);
			expect(suite.graded.filter(id => id === 'answer.md')).toHaveLength(1);
			expect(suite.blocked).toStrictEqual([]);
		},
	);

	test('each Grader runs once on a reply that several Cases read', async () => {
		expect.assertions(1);
		const suite = new StubSuite([ASK, YES, NO]);
		await suite.run({ ask: 1, yes: 1, no: 1 });
		expect(suite.graded.sort()).toStrictEqual(['answer.ts', 'answer.ts', 'gate.ts', 'tone.ts']);
	});

	test('an errored Session is never sent again in the same Invocation', async () => {
		expect.assertions(3);
		const suite = new StubSuite([ASK], { errors: ['The model is overloaded.'] });
		const [first] = await suite.run({ ask: 1 });
		expect(first?.status).toBe('errored');

		const again = await suite.run({ ask: 2 });
		expect(again).toStrictEqual([first]);
		expect(suite.sent).toHaveLength(1);
	});

	test('no Attempt starts after a Session errored', async () => {
		expect.assertions(2);
		const suite = new StubSuite([ASK], {
			errors: ['The model is overloaded.'],
			order: 'first-then-parallel',
		});
		const records = await suite.records({ ask: 3 });
		expect(suite.sent).toHaveLength(1);
		expect(records.map(({ status }) => status)).toStrictEqual([
			'errored',
			'interrupted',
			'interrupted',
		]);
	});

	test('after a stop, every Case of a Role reads the same Attempt under the same number', async () => {
		expect.assertions(2);
		const stop = new AbortController();
		const suite = new StubSuite([ASK, YES, NO], { cut: { id: 'yes', stop } });
		const records = await suite.records({ yes: 2, no: 2 });
		expect(records.map(({ case: id, attempt, status }) => [id, attempt, status])).toStrictEqual(
			[
				['yes', 1, 'completed'],
				['yes', 2, 'interrupted'],
				['no', 1, 'completed'],
				['no', 2, 'completed'],
			],
		);
		const [yes, , no] = records;
		const shared = { messages: [{ id: '0-1' }, {}] };
		// The Attempt that finished both Cases comes first.
		expect([yes, no]).toMatchObject([shared, shared]);
	});

	test('a refresh deletes the stored Attempts once and before the first step', async () => {
		expect.assertions(3);
		const stored = [replyOf('old', { scores: ['gate.ts', 'tone.ts'] })];
		const suite = new StubSuite([ASK], { stored, isRefreshed: true });
		await suite.refresh();
		expect(suite.stored).toBe(0);

		await suite.run({ ask: 1 });
		await suite.run({ ask: 2 });
		expect(suite.sent).toHaveLength(2);
		expect(suite.stored).toBe(2);
	});

	test('copies the Workspace only when a Session needs it', async () => {
		expect.assertions(4);
		const stored = ['a', 'b'].map(id => replyOf(id, { scores: ['gate.ts', 'tone.ts'] }));
		const cached = new StubSuite([ASK], { stored });
		await cached.run({ ask: 2 });
		expect(cached.sent).toHaveLength(0);
		expect(cached.copied).toHaveLength(0);

		const fresh = new StubSuite([ASK], { stored: stored.slice(1) });
		await fresh.run({ ask: 2 });
		expect(fresh.sent).toHaveLength(1);
		expect(fresh.copied).not.toHaveLength(0);
	});

	test('a stop before the first decision interrupts every Run', async () => {
		expect.assertions(2);
		const suite = new StubSuite([ASK, YES], { signal: AbortSignal.abort() });
		const records = await suite.records({ ask: 1, yes: 1 });
		expect(records.map(({ status }) => status)).toStrictEqual(['interrupted', 'interrupted']);
		expect(suite.sent).toHaveLength(0);
	});
});

type Pause = Promise<void>;

interface Fixture {
	readonly read?: Pause;
	readonly cleanup?: Pause;
	readonly wait?: ReadonlyMap<string, Pause>;
	/** The replies to the first message. */
	readonly stored?: readonly StoredReply[];
	/** What each new Session ends with. */
	readonly errors?: readonly string[];
	/** The IDs of the Graders that fail every reply. */
	readonly failing?: readonly string[];
	readonly signal?: AbortSignal;
	readonly order?: ConversationParts['scheduling']['runs'];
	readonly isRefreshed?: boolean;
	/** Stops the Invocation while the harness answers the first message of this Case. */
	readonly cut?: { readonly id: string; readonly stop: AbortController };
}

/** A conversation of Code Graders. It counts what reaches the harness, the Graders, and the disk. */
class StubSuite {
	/** The Cases whose messages the harness answered. */
	readonly sent: string[] = [];
	/** The Graders that ran. */
	readonly graded: string[] = [];
	/** The Root Cases whose Workspace a copy was requested for. */
	readonly copied: string[] = [];
	/** The messages that a Blocked Attempt missed. */
	readonly blocked: number[] = [];
	readonly #messages: Readonly<NonEmptyTuple<PlannedMessage>>;
	readonly #sessions: StoredReply[][];
	readonly #fixture: Fixture;
	/** The sender ends it as soon as a Session errors. */
	readonly #opening = new AbortController();
	readonly #conversation: Conversation;
	#previous = new Map<string, number>();

	/** Every Case follows the first one. */
	constructor([root, ...others]: Readonly<NonEmptyTuple<Case>>, fixture: Fixture = {}) {
		const { stored } = fixture;
		this.#fixture = fixture;
		this.#messages = [
			messageOf(root, [0], others.length > 0),
			...others.map((evalCase, index) => messageOf(evalCase, [0, index + 1], false)),
		];
		this.#sessions = this.#messages.map(() => []);
		if (typeof stored !== 'undefined') this.#sessions[0] = Array.from(stored);
		this.#conversation = new Conversation(
			{
				condition: 'plugin',
				start: { id: root.id, digest: 'start', external: [] },
				digests: new Map<string, string>(),
				messages: this.#messages,
			},
			this.#parts,
			fixture.isRefreshed ?? false,
		);
	}

	/** The stored replies to the first message. */
	get stored() {
		return this.#sessions[0]?.length;
	}

	async refresh() {
		await this.#conversation.refresh();
	}

	async run(counts: Readonly<Record<string, number>>) {
		const records = await this.records(counts);
		return records.filter(run => run.status !== 'interrupted');
	}

	async records(counts: Readonly<Record<string, number>>) {
		const previous = this.#previous;
		this.#previous = new Map(Object.entries(counts));
		return await this.#conversation.run({
			runs: this.#previous,
			previous,
			fail: error => {
				if (this.#fixture.cut?.stop.signal.aborted !== true) throw error;
			},
			onPlanned: ignore,
			onFinished: ignore,
		});
	}

	get #parts() {
		const {
			cut,
			read,
			cleanup,
			signal = cut?.stop.signal ?? NEVER,
			failing = [],
			order = 'parallel',
		} = this.#fixture;
		return {
			store: {
				open: async () =>
					await Promise.resolve({
						read: async () => await this.#read(),
						clear: async () => {
							for (const sessions of this.#sessions) sessions.length = 0;
							await Promise.resolve();
						},
						add: unexpected,
						lose: unexpected,
						block: async index => {
							this.blocked.push(index);
							await Promise.resolve();
						},
						writeScore: unexpected,
						logsOf: unexpected,
						[Symbol.dispose]: ignore,
					}),
				readResume: unexpected,
				async readScore({ scores }, { digest, schema }) {
					await read;
					if (scores.has(String(digest))) return schema.parse(PASSED);
				},
			},
			sender: {
				send: async (_, __, { index, previous }) =>
					await this.#send(index, previous?.reply.id),
				resumeOf: async () => await Promise.resolve(RESUME),
			},
			grader: {
				grade: async (_, { missing, onScore }) => {
					await Promise.all(
						missing.map(async plan => {
							if (plan.kind === 'judge') {
								this.graded.push(plan.judge.id);
								onScore(
									plan,
									new InvalidVoteError(
										{
											judge: plan.judge.id,
											vote: 1,
											retry: 1,
											reason: 'missing_output',
										},
										{ errors: [] },
									),
								);
								return;
							}

							const { id } = plan.named;
							this.graded.push(id);
							await this.#fixture.wait?.get(id);
							const value = failing.includes(id) ? FAILED : PASSED;
							onScore(plan, { kind: 'check', plan, value, reused: false });
						}),
					);
					if (
						missing.some(plan => plan.kind === 'check' && plan.named.id === 'gate.ts')
					) {
						await cleanup;
					}
				},
			},
			graders: GRADERS,
			starts: {
				workspace: async ({ id }) => {
					this.copied.push(id);
					await Promise.resolve();
				},
			},
			records: {
				root: '/',
				harness: 'stub',
				plugins: new Map<string, never>(),
				versions: { run: '1', judge: '1' },
			},
			scheduling: { runs: order, votes: 'parallel' },
			opening: this.#opening.signal,
			signal,
		} satisfies ConversationParts;
	}

	async #read() {
		return await Promise.resolve(
			this.#sessions.map(sessions => ({
				chain: { sessions: Array.from(sessions), reached: new Set<string>(), broken: [] },
				blocked: [],
			})),
		);
	}

	/** The Store has it as soon as the harness answered. */
	async #send(index: number, continues: string | undefined) {
		// A broken decision would otherwise send forever.
		if (this.sent.length > LIMIT) throw new Error('The conversation sends without an end.');

		const { errors = [], cut } = this.#fixture;
		if (typeof cut !== 'undefined') {
			const { id, stop } = cut;
			if (id === this.#messages[index]?.case.id && !stop.signal.aborted) {
				stop.abort();
				stop.signal.throwIfAborted();
			}
		}

		const id = `${index}-${this.sent.length}`;
		const reply = replyOf(id, { errors, scores: [], continues });
		this.sent.push(this.#messages[index]?.case.id ?? '');
		this.#sessions[index]?.push(reply);
		if (!reply.completed) this.#opening.abort(new Error('A Session errored.'));
		return await Promise.resolve(reply);
	}
}

function messageOf(evalCase: Case, path: PlannedMessage['path'], isFollowed: boolean) {
	return {
		case: evalCase,
		key: evalCase.id,
		settings: {},
		path,
		isSelected: true,
		isFollowed,
		declared: { dependencies: new Set<string>(), files: [] },
	} satisfies PlannedMessage;
}

interface Reply {
	readonly errors?: readonly string[];
	/** The IDs of the Graders that scored it. */
	readonly scores?: readonly string[];
	readonly continues?: string | undefined;
}

function replyOf(id: string, { errors = [], scores = [], continues }: Reply = {}): StoredReply {
	const state: Record<string, string> = {};
	const session = {
		startedAt: id,
		version: '1',
		session: { errors: Array.from(errors) },
		triggers: [],
		state,
		observed: state,
		pessimized: [],
		disclosed: [],
	};
	return {
		id,
		chain: 'chain',
		directory: id,
		startedAt: id,
		completed: errors.length === 0,
		local: true,
		state,
		observed: state,
		scores: new Set(scores.map(grader => DIGESTS.get(grader) ?? '')),
		evidence: { directory: id, ddl: {}, changes: [] },
		session: typeof continues === 'undefined' ? session : { ...session, continues },
	};
}

function unexpected(): never {
	throw new Error('No conversation of these tests needs it.');
}

function ignore() {
	// These tests read only the records.
}
