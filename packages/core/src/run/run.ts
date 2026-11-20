import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { runsDirectory } from '#results.ts';

import { diffHashes } from './changes.ts';
import { discoverSuite, type Suite } from './discover/discover.ts';
import { createFakeServer } from './fake/server.ts';
import { grade } from './grade.ts';
import { createJudge, type JudgeSession } from './judge.ts';
import { scoreRun, summarize, summarizeSuite } from './score.ts';
import { describeSession, runSession } from './session.ts';
import { resolveSettings, type Settings } from './settings.ts';
import { createTranscript, normalizeMessages } from './transcript.ts';
import { hashFiles, prepareWorkspace } from './workspace.ts';
import { createTemplate, openDatabase } from './world.ts';

export interface RunOptions {
	/** Project directory; results go to a new directory in `<root>/.ascendo/runs/`. */
	readonly root: string;
	readonly suite: string;
	readonly plugin: string;
	/** Skills the agent may use, as `name` or `plugin:skill`; every skill when unset. */
	readonly skills?: readonly string[];
	/** Aborts the current run; its temporary workspace is still deleted. */
	readonly signal: AbortSignal;
	readonly onRun: (result: RunResult) => void;
}

const REPORT_VERSION = 1;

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
	readonly skills: string[] | 'all';
	readonly results: string;
	readonly signal: AbortSignal;
}

export async function runSuite({ root, suite, plugin, skills, signal, onRun }: RunOptions) {
	const { config, servers: loaded, tasks } = await discoverSuite(suite);
	const settings = resolveSettings(config);
	const enabledSkills = typeof skills === 'undefined' ? 'all' : [...skills];
	const servers = await Promise.all(
		loaded.map(async server => ({
			server,
			template: await createTemplate(server.schema, server.search),
		})),
	);

	const name = basename(suite);
	const { directory, started } = await createRunDirectory(runsDirectory(root));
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
				skills: enabledSkills,
				results,
				signal,
			});
			runs.push(result);
			onRun(result);
		}
	}

	const summaries = tasks.map(({ id }) => summarizeTask(id, runs, settings.threshold));
	const report = {
		version: REPORT_VERSION,
		suite: name,
		started,
		settings: { ...settings, skills: enabledSkills },
		runs,
		tasks: summaries,
		summary: summarizeSuite(summaries.map(({ summary }) => summary)),
		cost: costOf(runs),
	};
	await writeFile(join(directory, 'report.json'), `${JSON.stringify(report, null, '\t')}\n`);
	return { directory, report };
}

export type Report = Awaited<ReturnType<typeof runSuite>>['report'];

async function runTask({
	suite,
	task,
	attempt,
	servers,
	settings,
	plugin,
	skills,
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
		skills,
		results,
		snapshot,
		signal,
	});

	const messages = normalizeMessages(task.prompt, session.messages);
	await writeFile(
		join(results, 'transcript.jsonl'),
		messages.map(message => `${JSON.stringify(message)}\n`).join(''),
	);

	const judgeSessions: JudgeSession[] = [];
	const judges = task.judges.map(judge =>
		createJudge(judge, {
			prompt: task.prompt,
			settings: settings.judge,
			results,
			signal,
			onVote(vote) {
				judgeSessions.push(vote);
			},
		}),
	);
	const outcomes = await grade(
		[...task.graders, ...judges],
		{
			transcript: createTranscript(messages, calls),
			workspace: { root: snapshot, changes },
			db: Object.fromEntries(worlds.map(({ id, db }) => [id, db])),
		},
		{ task: task.id, attempt },
	);

	const { score, passed } = scoreRun(outcomes, settings.threshold);
	const result = {
		suite,
		task: task.id,
		attempt,
		score,
		passed,
		graders: outcomes,
		changes,
		session: describeSession(session),
		judgeSessions,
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
	'task' | 'settings' | 'plugin' | 'skills' | 'results' | 'signal'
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
	skills,
	results,
	snapshot,
	signal,
}: AgentOptions) {
	await using fakeServers = new AsyncDisposableStack();
	const toolFailure = new AbortController();
	const fakes = worlds.map(world => startFake(fakeServers, world, toolFailure));
	await using workspace = await prepareWorkspace(task.workspace);

	const before = await hashFiles(workspace.path);
	// The first tool failure ends the session, and its error becomes the error of the run.
	const session = await runSession({
		prompt: task.prompt,
		options: {
			...settings.run,
			...task.frontMatter,
			cwd: workspace.path,
			plugins: [{ type: 'local', path: plugin }],
			skills,
			mcpServers: Object.fromEntries(fakes.map(({ id, config }) => [id, config])),
			systemPrompt: { type: 'preset', preset: 'claude_code' },
			permissionMode: 'auto',
		},
		signal: AbortSignal.any([signal, toolFailure.signal]),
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

function startFake(
	fakeServers: AsyncDisposableStack,
	world: OpenWorld,
	toolFailure: AbortController,
) {
	const { config, calls } = createFakeServer({
		...world,
		onFailure(error) {
			toolFailure.abort(error);
		},
	});
	fakeServers.defer(async () => {
		await config.instance.close();
	});
	return { id: world.id, config, calls };
}

/** The random suffix keeps apart two invocations that start in the same second. */
async function createRunDirectory(parent: string) {
	await mkdir(parent, { recursive: true });

	const started = Temporal.Now.instant().toString({ smallestUnit: 'second' });
	// Windows forbids `:` in file names.
	const directory = await mkdtemp(join(parent, `${started.replaceAll(':', '')}-`));
	return { directory, started };
}

function costOf(runs: readonly RunResult[]) {
	const judgeSessions = runs.flatMap(({ judgeSessions: sessions }) => sessions);
	return {
		agentUsd: sumCost(runs.map(({ session }) => session)),
		judgeUsd: sumCost(judgeSessions.map(({ session }) => session)),
	};
}

function sumCost(sessions: readonly { readonly costUsd: number | undefined }[]) {
	return sessions.reduce((total, { costUsd }) => total + (costUsd ?? 0), 0);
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
