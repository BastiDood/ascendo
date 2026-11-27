import { glob, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { test as hasFrontMatter } from '@std/front-matter/test';
import { extract } from '@std/front-matter/yaml';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { toPosix } from '#posix.ts';
import { assertSuiteDirectory } from '#suite/directory.ts';
import { groupServerFiles, type ServerFiles } from '#suite/servers.ts';

import {
	continuedTurn,
	groupConversationFiles,
	linkTurns,
	turnKey,
	type ConversationFiles,
	type TurnLink,
} from './conversations.ts';
import {
	ConfigModule,
	GraderModule,
	parseSuiteFile,
	JudgeFrontMatter,
	PromptFrontMatter,
	SchemaModule,
	ToolModule,
	TurnFrontMatter,
	WorldModule,
	type GraderExport,
	type SessionOverrides,
	type ToolExport,
	type WorldExport,
} from './parse.ts';
import { groupTaskFiles, type GraderFile, type TaskFiles } from './tasks.ts';
import { resolveWorld, type ServerStart } from './worlds.ts';

const SERVER_FILES = ['servers/*/*.ts', 'servers/*/+schema.sql'];

const TASK_FILES = [
	'tasks/*/+prompt.md',
	'tasks/*/+world.ts',
	'tasks/*/+workspace',
	'tasks/*/+graders/*.ts',
	'tasks/*/+graders/*.md',
];

const CONVERSATION_FILES = [
	'conversations/*/*.md',
	'conversations/*/+world.ts',
	'conversations/*/+workspace',
];

/** A continued task starts from what its turn left, so a start of its own would be ignored. */
export class TaskStartStateError extends AscendoError {
	override readonly name = 'TaskStartStateError';
	readonly task: string;

	constructor(task: string) {
		super(`Task ${task} continues a turn, so it cannot have a +world.ts or a +workspace/.`);
		this.task = task;
	}
}

export interface NamedTool {
	readonly name: string;
	readonly tool: ToolExport;
}

export interface Server {
	readonly id: string;
	readonly schema: SchemaModule;
	/** `+schema.sql`, the statements that Drizzle cannot define, such as virtual tables and triggers. */
	readonly sql?: string;
	readonly tools: readonly NamedTool[];
}

export interface Judge {
	readonly id: string;
	readonly frontMatter: JudgeFrontMatter;
	readonly rubric: string;
}

export interface NamedGrader {
	readonly id: string;
	readonly grader: GraderExport;
}

export interface Conversation {
	readonly id: string;
	readonly directory: string;
	readonly world: readonly ServerStart<Server>[];
	readonly workspace?: string;
}

export interface Turn {
	readonly id: string;
	readonly prompt: string;
	readonly overrides: SessionOverrides;
	readonly conversation: Conversation;
	readonly parent?: Turn;
}

export interface Task {
	readonly id: string;
	readonly directory: string;
	readonly prompt: string;
	readonly overrides: SessionOverrides;
	/** The skills and agents of the plugin that every counted run must fire. */
	readonly triggers: readonly string[];
	readonly world: readonly ServerStart<Server>[];
	readonly workspace?: string;
	readonly graders: readonly NamedGrader[];
	readonly judges: readonly Judge[];
	readonly continues?: Turn;
}

/** Every reference of the suite is resolved here, so that nothing downstream looks a name up. */
export async function discoverSuite(suite: string) {
	await assertSuiteDirectory(suite);

	const [serverPaths, taskPaths, conversationPaths, { default: config }] = await Promise.all([
		globSuite(suite, SERVER_FILES),
		globSuite(suite, TASK_FILES),
		globSuite(suite, CONVERSATION_FILES),
		importModule(suite, '+config.ts', ConfigModule),
	]);

	const [servers, tasks, conversations] = await Promise.all([
		Promise.all(
			groupServerFiles(serverPaths).map(async files => await loadServer(suite, files)),
		),
		Promise.all(groupTaskFiles(taskPaths).map(async files => await loadTask(suite, files))),
		Promise.all(
			groupConversationFiles(conversationPaths).map(
				async files => await loadConversation(suite, files),
			),
		),
	]);

	const turns = new Map(
		conversations.flatMap(conversation =>
			linkConversation(conversation, servers).map(turn => [turnKey(turn), turn] as const),
		),
	);

	return { config, tasks: tasks.map(task => linkTask(task, servers, turns)) };
}
export type {
	ConfigExport,
	GraderExport,
	JudgeFrontMatter,
	SchemaModule,
	SessionOverrides,
	ToolExport,
} from './parse.ts';
export type { FaultedTool, Insert, ServerStart } from './worlds.ts';
export { turnKey } from './conversations.ts';

async function globSuite(suite: string, patterns: readonly string[]) {
	return await Array.fromAsync(glob(patterns, { cwd: suite }), path => toPosix(path));
}

async function loadServer(suite: string, { id, schema, sql, tools }: ServerFiles) {
	const [exports, statements, loaded] = await Promise.all([
		loadSchema(suite, schema),
		typeof sql === 'undefined' ? sql : readFile(join(suite, sql), 'utf8'),
		Promise.all(
			tools.map(async ({ name, file }) => {
				const { default: tool } = await importModule(suite, file, ToolModule);
				return { name, tool };
			}),
		),
	]);

	const server: Writable<Server> = { id, schema: exports, tools: loaded };
	if (typeof statements !== 'undefined') server.sql = statements;
	return server;
}

async function loadSchema(suite: string, file: string | undefined) {
	const empty: SchemaModule = {};
	return typeof file === 'undefined' ? empty : await importModule(suite, file, SchemaModule);
}

async function loadTask(
	suite: string,
	{ id, prompt, world, workspace, graders, judges }: TaskFiles,
) {
	const [loadedPrompt, loadedWorld, loadedGraders, loadedJudges] = await Promise.all([
		loadMarkdown(suite, prompt, PromptFrontMatter),
		loadWorld(suite, world),
		Promise.all(
			graders.map(async ({ id: grader, file }) => {
				const { default: loaded } = await importModule(suite, file, GraderModule);
				return { id: grader, grader: loaded };
			}),
		),
		Promise.all(judges.map(async judge => await loadJudge(suite, judge))),
	]);

	const {
		frontMatter: { triggers, after, ...overrides },
		body,
	} = loadedPrompt;
	const hasStartState = typeof world !== 'undefined' || typeof workspace !== 'undefined';
	if (typeof after !== 'undefined' && hasStartState) throw new TaskStartStateError(id);

	return {
		id,
		directory: join(suite, 'tasks', id),
		prompt: body,
		overrides,
		triggers,
		after,
		world: loadedWorld,
		workspace: typeof workspace === 'undefined' ? workspace : join(suite, workspace),
		graders: loadedGraders,
		judges: loadedJudges,
	};
}

type LoadedTask = Awaited<ReturnType<typeof loadTask>>;

async function loadConversation(suite: string, { id, world, workspace, turns }: ConversationFiles) {
	const [loadedWorld, loadedTurns] = await Promise.all([
		loadWorld(suite, world),
		Promise.all(
			turns.map(async ({ id: turn, file }) => {
				const {
					frontMatter: { after, ...overrides },
					body,
				} = await loadMarkdown(suite, file, TurnFrontMatter);
				const loaded: Writable<LoadedTurn> = { id: turn, prompt: body, overrides };
				if (typeof after !== 'undefined') loaded.after = after;
				return loaded;
			}),
		),
	]);

	return {
		id,
		directory: join(suite, 'conversations', id),
		world: loadedWorld,
		workspace: typeof workspace === 'undefined' ? workspace : join(suite, workspace),
		turns: loadedTurns,
	};
}

type LoadedConversation = Awaited<ReturnType<typeof loadConversation>>;

interface LoadedTurn extends TurnLink {
	readonly prompt: string;
	readonly overrides: SessionOverrides;
}

function linkConversation(
	{ id, directory, world, workspace, turns }: LoadedConversation,
	servers: readonly Server[],
) {
	const conversation: Writable<Conversation> = {
		id,
		directory,
		world: resolveWorld(`Conversation ${id}`, world, servers),
	};
	if (typeof workspace !== 'undefined') conversation.workspace = workspace;

	return linkTurns<LoadedTurn, Turn>(id, turns, ({ id: turn, prompt, overrides }, parent) => {
		const built: Writable<Turn> = { id: turn, prompt, overrides, conversation };
		if (typeof parent !== 'undefined') built.parent = parent;
		return built;
	});
}

function linkTask(
	{ after, world, workspace, ...task }: LoadedTask,
	servers: readonly Server[],
	turns: ReadonlyMap<string, Turn>,
) {
	const linked: Writable<Task> = {
		...task,
		world: resolveWorld(`Task ${task.id}`, world, servers),
	};
	if (typeof workspace !== 'undefined') linked.workspace = workspace;
	if (typeof after !== 'undefined') {
		linked.continues = continuedTurn(`Task ${task.id}`, turns, after);
	}

	return linked;
}

async function loadJudge(suite: string, { id, file }: GraderFile) {
	const { frontMatter, body } = await loadMarkdown(suite, file, JudgeFrontMatter);
	return { id, frontMatter, rubric: body };
}

async function loadMarkdown<FrontMatter>(
	suite: string,
	file: string,
	schema: z.ZodType<FrontMatter>,
) {
	// A CRLF checkout must give the agent, the judges, and the session keys the same text.
	const raw = await readFile(join(suite, file), 'utf8');
	const text = raw.replaceAll('\r\n', '\n');
	const { attrs, body } = hasFrontMatter(text, ['yaml'])
		? extract(text)
		: { attrs: {}, body: text };

	return { frontMatter: parseSuiteFile(schema, attrs, file), body: body.trim() };
}

async function loadWorld(suite: string, file: string | undefined) {
	const empty: WorldExport = {};
	if (typeof file === 'undefined') return empty;

	const { default: world } = await importModule(suite, file, WorldModule);
	return world;
}

async function importModule<Output>(suite: string, file: string, schema: z.ZodType<Output>) {
	const { href } = pathToFileURL(join(suite, file));
	return parseSuiteFile(schema, await import(href), file);
}
