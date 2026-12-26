import { describe, expect, test } from 'vitest';

import { codeDigests, judgeDigests, type PlannedScore } from '#grading/index.ts';
import type { StoredReply } from '#store/index.ts';
import { caseOf, checkOf } from '#suite/discover/cases/case.fixture.ts';

import type { Scored } from './grade/index.ts';
import { Conversation, type ConversationParts } from './index.ts';

const RUNS = 3;
const LIMIT = 10;
const PASSED = { value: true, score: 1 };
const { signal: NEVER } = new AbortController();

const CHECK = checkOf('answer.ts');
const CASE = caseOf({ graders: [CHECK] });
const GRADERS = {
	codeDigests: codeDigests(
		async () => await Promise.resolve({ digest: 'source of the Grader', external: [] }),
	),
	judgeDigests: judgeDigests({ harness: 'stub', runtime: 'stub', settings: {} }),
};
const { digest: SCORED } = await GRADERS.codeDigests.get(CASE).get(CHECK);
const PLANNED = {
	case: CASE,
	condition: 'plugin',
	start: { id: CASE.id, digest: 'start', external: [] },
	digests: new Map<string, string>(),
	messages: [{ case: CASE, key: 'chain', settings: {} }],
} as const;

describe(Conversation, () => {
	test('an errored Session is never sent again in the same Invocation', async () => {
		expect.assertions(3);

		const suite = new StubSuite({ errors: ['The model is overloaded.'] });
		const first = await suite.wave(RUNS, 0);
		expect(first.map(({ status }) => status)).toStrictEqual(['errored', 'errored', 'errored']);
		expect(suite.sent).toHaveLength(RUNS);

		await suite.wave(RUNS + 1, RUNS);
		expect(suite.sent).toHaveLength(RUNS + 1);
	});

	test('copies the Workspace only when a Session can still need it', async () => {
		expect.assertions(4);

		const stored = ['a', 'b', 'c'].map(id => replyOf(id));
		const cached = new StubSuite({ stored });
		await cached.wave(RUNS, 0);
		expect(cached.sent).toHaveLength(0);
		expect(cached.copied).toHaveLength(0);

		const fresh = new StubSuite({ stored: stored.slice(1) });
		await fresh.wave(RUNS, 0);
		expect(fresh.sent).toHaveLength(1);
		expect(fresh.copied).not.toHaveLength(0);
	});

	test('a stop before the first decision interrupts every Run', async () => {
		expect.assertions(2);

		const suite = new StubSuite({ signal: AbortSignal.abort() });
		const runs = await suite.wave(RUNS, 0);
		expect(runs.map(({ status }) => status)).toStrictEqual([
			'interrupted',
			'interrupted',
			'interrupted',
		]);
		expect(suite.sent).toHaveLength(0);
	});
});

interface Fixture {
	readonly stored?: readonly StoredReply[];
	/** What each new Session ends with. */
	readonly errors?: readonly string[];
	readonly signal?: AbortSignal;
}

/** A conversation of one message with one Code Grader. It counts what reaches the harness and the disk. */
class StubSuite {
	/** The IDs of the Sessions that the harness ran. */
	readonly sent: string[] = [];
	/** The Cases whose Workspace a copy was requested for. */
	readonly copied: string[] = [];
	readonly #sessions: StoredReply[];
	readonly #errors: readonly string[];
	readonly #conversation: Conversation;

	constructor({ stored = [], errors = [], signal = NEVER }: Fixture) {
		this.#sessions = Array.from(stored);
		this.#errors = errors;
		this.#conversation = new Conversation(PLANNED, this.#partsWith(signal), false);
	}

	async wave(runs: number, before: number) {
		return await this.#conversation.run({
			runs,
			before,
			fail(error) {
				throw error;
			},
			onPlanned: ignore,
			onFinished: ignore,
		});
	}

	#partsWith(signal: AbortSignal) {
		return {
			store: {
				open: async () =>
					await Promise.resolve({
						read: async () => await this.#read(),
						clear: unexpected,
						add: unexpected,
						lose: unexpected,
						block: unexpected,
						writeScore: unexpected,
						logsOf: unexpected,
						[Symbol.dispose]: ignore,
					}),
				readResume: unexpected,
				async readScore({ scores }, { digest, schema }) {
					await Promise.resolve();
					if (scores.has(String(digest))) return schema.parse(PASSED);
				},
			},
			sender: { send: async () => await this.#send(), resumeOf: unexpected },
			grader: {
				async grade(_, { missing }) {
					const scores = new Map<PlannedScore, Scored>();
					for (const plan of missing) {
						if (plan.kind === 'judge') continue;
						scores.set(plan, { kind: 'check', plan, value: PASSED, reused: false });
					}
					return await Promise.resolve(scores);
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
			scheduling: { runs: 'parallel', votes: 'parallel' },
			maxRuns: RUNS,
			signal,
		} satisfies ConversationParts;
	}

	async #read() {
		const sessions = Array.from(this.#sessions);
		const chain = { sessions, reached: new Set<string>(), broken: [] };
		return await Promise.resolve({ chains: [chain], blocked: [] });
	}

	/** The Store has it as soon as the harness answered. */
	async #send() {
		// A broken decision would otherwise send forever.
		if (this.sent.length > LIMIT) throw new Error('The conversation sends without an end.');

		const reply = replyOf(`new-${this.sent.length}`, { errors: this.#errors, scores: [] });
		this.sent.push(reply.id);
		this.#sessions.push(reply);
		return await Promise.resolve(reply);
	}
}

interface Reply {
	readonly errors?: readonly string[];
	/** The digests of the Graders that scored it. */
	readonly scores?: readonly string[];
}

function replyOf(id: string, { errors = [], scores = [SCORED] }: Reply = {}) {
	const state: Record<string, string> = {};
	return {
		id,
		chain: 'chain',
		directory: id,
		startedAt: id,
		completed: errors.length === 0,
		local: true,
		state,
		observed: state,
		scores: new Set(scores),
		evidence: { directory: id, ddl: {}, changes: [] },
		session: {
			startedAt: id,
			version: '1',
			session: { errors: Array.from(errors) },
			triggers: [],
			state,
			observed: state,
			pessimized: [],
			disclosed: [],
		},
	} satisfies StoredReply;
}

function unexpected(): never {
	throw new Error('No conversation of these tests needs it.');
}

function ignore() {
	// These tests read only the records.
}
