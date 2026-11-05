import { cp, mkdir, mkdtemp, open, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { SDKMessage, SDKResultMessage } from '@anthropic-ai/claude-agent-sdk';

import { diffHashes } from './changes.ts';
import { discoverSuite, type Suite } from './discover/discover.ts';
import { createFakeServer } from './fake/server.ts';
import { grade } from './grade.ts';
import { scoreRun, summarize } from './score.ts';
import { runSession, type Session, type SessionOptions } from './session.ts';
import { resolveSettings, type Settings } from './settings.ts';
import { createTranscript, normalizeMessages } from './transcript.ts';
import { hashFiles, prepareWorkspace } from './workspace.ts';
import { createTemplate, openDatabase } from './world.ts';

export interface RunOptions {
	/** Project directory; results go to a new directory in `<root>/.ascendo/runs/`. */
	readonly root: string;
	readonly suite: string;
	readonly plugin: string;
	/** Aborts the current run; its temporary workspace is still deleted. */
	readonly signal: AbortSignal;
	readonly onRun: (result: RunResult) => void;
}

type Task = Suite['tasks'][number];
type Server = Suite['servers'][number];

interface PreparedServer {
	readonly server: Server;
	readonly template: Uint8Array;
}

interface RunContext {
	readonly suite: string;
	readonly task: Task;
	readonly attempt: number;
	readonly servers: readonly PreparedServer[];
	readonly settings: Settings;
	readonly plugin: string;
	readonly results: string;
	readonly signal: AbortSignal;
}

export async function runSuite({ root, suite, plugin, signal, onRun }: RunOptions) {
	const { config, servers: loaded, tasks } = await discoverSuite(suite);
	const settings = resolveSettings(config);
	const servers = await Promise.all(
		loaded.map(async server => ({
			server,
			template: await createTemplate(server.schema, server.search),
		})),
	);

	const name = basename(suite);
	const directory = await createRunDirectory(join(root, '.ascendo', 'runs'));
	const runs: RunResult[] = [];
	for (const task of tasks) {
		for (let attempt = 1; attempt <= settings.runs; ++attempt) {
			const results = join(directory, task.id, attempt.toString());
			// oxlint-disable-next-line no-await-in-loop -- runs are sequential until concurrency limits exist
			const result = await runTask({
				suite: name,
				task,
				attempt,
				servers,
				settings,
				plugin,
				results,
				signal,
			});
			runs.push(result);
			onRun(result);
		}
	}

	return {
		suite: name,
		directory,
		settings,
		tasks: tasks.map(({ id }) => summarizeTask(id, runs, settings.threshold)),
	};
}

async function runTask({
	suite,
	task,
	attempt,
	servers,
	settings,
	plugin,
	results,
	signal,
}: RunContext) {
	await mkdir(results, { recursive: true });

	using databases = new DisposableStack();
	const worlds = servers.map(server => openWorld(databases, task, server));
	const snapshot = join(results, 'workspace');
	const { session, changes, calls } = await runAgent({
		task,
		worlds,
		settings,
		plugin,
		results,
		snapshot,
		signal,
	});

	const messages = normalizeMessages(task.prompt, session.messages);
	await writeFile(
		join(results, 'transcript.jsonl'),
		messages.map(message => `${JSON.stringify(message)}\n`).join(''),
	);

	const outcomes = await grade(task.graders, {
		transcript: createTranscript(messages, calls),
		workspace: { root: snapshot, changes },
		db: Object.fromEntries(worlds.map(({ id, db }) => [id, db])),
	});

	const { score, passed } = scoreRun(outcomes, settings.threshold);
	const result = {
		suite,
		task: task.id,
		attempt,
		score,
		passed,
		graders: outcomes,
		judges: { skipped: task.judges },
		changes,
		session: describeSession(session),
	};
	await writeFile(join(results, 'result.json'), `${JSON.stringify(result, null, '\t')}\n`);
	return result;
}

export type RunResult = Awaited<ReturnType<typeof runTask>>;

function openWorld(
	databases: DisposableStack,
	{ world: worlds }: Task,
	{ server: { id, schema, tools }, template }: PreparedServer,
) {
	const world = worlds[id];
	const db = openDatabase(template, schema, world?.rows ?? {});
	databases.use(db.$client);
	return { id, tools, db, faults: world?.faults ?? {} };
}

type OpenWorld = ReturnType<typeof openWorld>;

interface AgentOptions extends Pick<
	RunContext,
	'task' | 'settings' | 'plugin' | 'results' | 'signal'
> {
	readonly worlds: readonly OpenWorld[];
	readonly snapshot: string;
}

/** Releases the fake servers and the workspace before grading, which needs only the databases and the snapshot. */
async function runAgent({
	task,
	worlds,
	settings,
	plugin,
	results,
	snapshot,
	signal,
}: AgentOptions) {
	await using fakeServers = new AsyncDisposableStack();
	const fakes = worlds.map(world => startFake(fakeServers, world));
	await using workspace = await prepareWorkspace(task.workspace);

	const before = await hashFiles(workspace.path);
	const session = await recordSession({
		cwd: workspace.path,
		prompt: task.prompt,
		plugin,
		servers: Object.fromEntries(fakes.map(({ id, config }) => [id, config])),
		settings: settings.run,
		signal,
		raw: join(results, 'raw.jsonl'),
	});
	const after = await hashFiles(workspace.path);
	await cp(workspace.path, snapshot, { recursive: true });

	return {
		session,
		changes: diffHashes(before, after),
		calls: Object.fromEntries(fakes.map(({ id, calls }) => [id, Object.fromEntries(calls)])),
	};
}

function startFake(fakeServers: AsyncDisposableStack, world: OpenWorld) {
	const { config, calls } = createFakeServer(world);
	fakeServers.defer(async () => {
		await config.instance.close();
	});
	return { id: world.id, config, calls };
}

/** The random suffix keeps apart two invocations that start in the same second. */
async function createRunDirectory(parent: string) {
	await mkdir(parent, { recursive: true });

	// Windows forbids `:` in file names.
	const started = Temporal.Now.instant().toString({ smallestUnit: 'second' }).replaceAll(':', '');
	return await mkdtemp(join(parent, `${started}-`));
}

interface RecordOptions extends Omit<SessionOptions, 'onMessage'> {
	/** Each message is written as it arrives, so that a run that crashes still leaves its messages. */
	readonly raw: string;
}

async function recordSession({ raw, ...options }: RecordOptions) {
	await using handle = await open(raw, 'w');
	return await runSession({
		...options,
		async onMessage(message: SDKMessage) {
			await handle.write(`${JSON.stringify(message)}\n`);
		},
	});
}

function describeSession({ init, result }: Session) {
	return {
		model: init?.model,
		apiKeySource: init?.apiKeySource,
		claudeCodeVersion: init?.claude_code_version,
		outcome: result?.subtype,
		turns: result?.num_turns,
		durationMs: result?.duration_ms,
		costUsd: result?.total_cost_usd,
		errors: errorsOf(result),
	};
}

function errorsOf(result: SDKResultMessage | undefined) {
	if (typeof result === 'undefined') return ['The session ended without a result.'];
	if (result.subtype === 'success') return result.is_error ? [result.result] : [];
	return result.errors;
}

function summarizeTask(id: string, runs: readonly RunResult[], threshold: number) {
	const own = runs.filter(({ task }) => task === id);
	const graders = Map.groupBy(
		own.flatMap(({ graders: outcomes }) => outcomes),
		({ id: grader }) => grader,
	);

	const scores = own.map(({ score }) => score);
	return {
		id,
		summary: summarize(scores, threshold),
		graders: graders
			.entries()
			.map(([grader, outcomes]) => {
				const graderScores = outcomes.map(({ score }) => score);
				return { id: grader, summary: summarize(graderScores, threshold) };
			})
			.toArray(),
	};
}
