import { cp, mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import { runsDirectory } from '#results.ts';

import { diffHashes } from './changes.ts';
import { discoverSuite, type Suite } from './discover/discover.ts';
import { createFakeServer } from './fake/server.ts';
import { grade } from './grade.ts';
import { createJudge, type JudgeSession } from './judge.ts';
import {
	scoreRun,
	summarizeSuite,
	summarizeTasks,
	type SuiteSummary,
	type TaskSummary,
} from './score.ts';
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
	/** Aborts the current run; its temporary workspace is still deleted. */
	readonly signal: AbortSignal;
	readonly onRun: (result: RunResult) => void;
}

const REPORT_VERSION = 2;

export interface Report {
	readonly version: typeof REPORT_VERSION;
	readonly suite: string;
	readonly started: string;
	readonly settings: Settings;
	readonly runs: readonly RunResult[];
	readonly tasks: readonly TaskSummary[];
	readonly summary: SuiteSummary;
	/** The aggregates of the baseline runs, only in an ablation. */
	baseline?: SuiteSummary;
	readonly cost: ReturnType<typeof costOf>;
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
	readonly skills: string[] | 'all';
	readonly baseline: boolean;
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
	const { directory, started } = await createRunDirectory(runsDirectory(root));
	const runs: RunResult[] = [];
	for (const task of tasks) {
		for (const arm of armsOf(task, settings.ablation)) {
			const folder = arm.baseline ? 'baseline' : 'skill';
			for (let attempt = 1; attempt <= settings.runs; ++attempt) {
				const results = join(directory, task.id, attempt.toString(), folder);
				// oxlint-disable-next-line no-await-in-loop -- runs are sequential until concurrency limits exist
				const result = await runTask({
					suite: name,
					task,
					attempt,
					servers,
					settings,
					plugin,
					...arm,
					results,
					signal,
				});
				runs.push(result);
				onRun(result);
			}
		}
	}

	const { summaries, baselines } = summarizeTasks(
		tasks.map(({ id }) => id),
		runs,
		settings.threshold,
		settings.ablation,
	);
	const report: Report = {
		version: REPORT_VERSION,
		suite: name,
		started,
		settings,
		runs,
		tasks: summaries,
		summary: summarizeSuite(summaries.map(({ summary }) => summary)),
		cost: costOf(runs),
	};
	if (settings.ablation) report.baseline = summarizeSuite(baselines);
	await writeFile(join(directory, 'report.json'), `${JSON.stringify(report, null, '\t')}\n`);
	return { directory, report };
}

async function runTask({
	suite,
	task,
	attempt,
	servers,
	settings,
	plugin,
	skills,
	baseline,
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
		baseline,
		skills,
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
			// Only the plugin under test contributes skills.
			settings: { disableBundledSkills: true },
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

function sumCost(sessions: readonly { readonly costUsd?: number }[]) {
	return sessions.reduce((total, { costUsd }) => total + (costUsd ?? 0), 0);
}

/** A task that already runs without skills is its own baseline. */
function armsOf({ frontMatter }: Task, ablation: boolean) {
	const skills = frontMatter.skills ?? 'all';
	const arms: Pick<RunContext, 'baseline' | 'skills'>[] = [{ baseline: false, skills }];
	const hasSkills = skills === 'all' || skills.length > 0;
	if (ablation && hasSkills) arms.push({ baseline: true, skills: [] });
	return arms;
}
