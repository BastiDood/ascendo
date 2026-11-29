import { glob, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { test as hasFrontMatter } from '@std/front-matter/test';
import { extract } from '@std/front-matter/yaml';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { toPosix } from '#posix.ts';
import type { Role } from '#run/role.ts';
import { assertSuiteDirectory } from '#suite/directory.ts';
import { groupPluginServerFiles, groupServerFiles, type ServerFiles } from '#suite/servers.ts';

import { groupCaseFiles, type GraderFile, type CaseFiles } from './cases.ts';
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
import {
	checkFakes,
	InheritedPluginsError,
	pluginSetOf,
	serversFor,
	type DeclaringPlugin,
} from './plugins.ts';
import { resolveWorld, type ServerStart } from './worlds.ts';

const SERVER_FILES = ['servers/*/*.ts', 'servers/*/+schema.sql'];

/** The fakes of the MCP servers that the plugins declare, by plugin. */
const PLUGIN_SERVER_FILES = ['plugins/*/*/*.ts', 'plugins/*/*/+schema.sql'];

const CASE_FILES = [
	'cases/*/+prompt.md',
	'cases/*/+world.ts',
	'cases/*/+workspace',
	'cases/*/+graders/*.ts',
	'cases/*/+graders/*.md',
];

const CONVERSATION_FILES = [
	'conversations/*/*.md',
	'conversations/*/+world.ts',
	'conversations/*/+workspace',
];

/** A continued case starts from what its turn left, so a start of its own would be ignored. */
export class CaseStartStateError extends AscendoError {
	override readonly name = 'CaseStartStateError';
	readonly case: string;

	constructor(evalCase: string) {
		super(`Case ${evalCase} continues a turn, so it cannot have a +world.ts or a +workspace/.`);
		this.case = evalCase;
	}
}

export interface NamedTool {
	readonly name: string;
	readonly tool: ToolExport;
}

export interface Server {
	/** The MCP server name: `<server>`, or `plugin:<plugin>:<server>` for the fake of a plugin server. */
	readonly id: string;
	/** The plugin whose server this fakes, which only its sessions load; absent for a user server. */
	readonly plugin?: string;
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
	/** The plugins that the plugin arm loads, sorted; a child turn loads the plugins of its parent. */
	readonly plugins: readonly string[];
}

export interface Case {
	readonly id: string;
	readonly directory: string;
	readonly prompt: string;
	readonly overrides: SessionOverrides;
	readonly role: Role;
	/** The skills and agents of the plugin that every plugin run should fire. */
	readonly triggers: readonly string[];
	readonly world: readonly ServerStart<Server>[];
	readonly workspace?: string;
	readonly graders: readonly NamedGrader[];
	readonly judges: readonly Judge[];
	readonly continues?: Turn;
	/** The plugins that the plugin arm loads, sorted; a continued case loads the plugins of its turn. */
	readonly plugins: readonly string[];
}

/** Every reference of the suite is resolved here, so that nothing downstream looks a name up. */
export async function discoverSuite(suite: string, plugins: readonly DeclaringPlugin[]) {
	await assertSuiteDirectory(suite);

	const [serverPaths, pluginServerPaths, casePaths, conversationPaths, { default: config }] =
		await Promise.all([
			globSuite(suite, SERVER_FILES),
			globSuite(suite, PLUGIN_SERVER_FILES),
			globSuite(suite, CASE_FILES),
			globSuite(suite, CONVERSATION_FILES),
			importModule(suite, '+config.ts', ConfigModule),
		]);

	const [servers, cases, conversations] = await Promise.all([
		Promise.all(
			[...groupServerFiles(serverPaths), ...groupPluginServerFiles(pluginServerPaths)].map(
				async files => await loadServer(suite, files),
			),
		),
		Promise.all(groupCaseFiles(casePaths).map(async files => await loadCase(suite, files))),
		Promise.all(
			groupConversationFiles(conversationPaths).map(
				async files => await loadConversation(suite, files),
			),
		),
	]);

	const names = plugins.map(({ name }) => name);
	const known = new Set(names);
	const sets = { known, fallback: pluginSetOf('+config.ts', config.plugins, names, known) };

	const turns = new Map(
		conversations.flatMap(conversation =>
			linkConversation(conversation, servers, sets).map(
				turn => [turnKey(turn), turn] as const,
			),
		),
	);
	const linked = cases.map(evalCase => linkCase(evalCase, servers, turns, sets));

	const used = new Set([...linked, ...turns.values()].flatMap(({ plugins: set }) => set));
	checkFakes(plugins, used, servers);

	return { config, cases: linked };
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

async function loadServer(suite: string, { id, plugin, schema, sql, tools }: ServerFiles) {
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
	if (typeof plugin !== 'undefined') server.plugin = plugin;
	return server;
}

async function loadSchema(suite: string, file: string | undefined) {
	const empty: SchemaModule = {};
	return typeof file === 'undefined' ? empty : await importModule(suite, file, SchemaModule);
}

async function loadCase(
	suite: string,
	{ id, prompt, world, workspace, graders, judges }: CaseFiles,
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
		frontMatter: { role, triggers, after, plugins, ...overrides },
		body,
	} = loadedPrompt;
	const hasStartState = typeof world !== 'undefined' || typeof workspace !== 'undefined';
	if (typeof after !== 'undefined' && hasStartState) throw new CaseStartStateError(id);

	return {
		id,
		directory: join(suite, 'cases', id),
		prompt: body,
		overrides,
		role,
		triggers,
		after,
		plugins,
		world: loadedWorld,
		workspace: typeof workspace === 'undefined' ? workspace : join(suite, workspace),
		graders: loadedGraders,
		judges: loadedJudges,
	};
}

type LoadedCase = Awaited<ReturnType<typeof loadCase>>;

async function loadConversation(suite: string, { id, world, workspace, turns }: ConversationFiles) {
	const [loadedWorld, loadedTurns] = await Promise.all([
		loadWorld(suite, world),
		Promise.all(
			turns.map(async ({ id: turn, file }) => {
				const {
					frontMatter: { after, plugins, ...overrides },
					body,
				} = await loadMarkdown(suite, file, TurnFrontMatter);
				const loaded: Writable<LoadedTurn> = { id: turn, prompt: body, overrides };
				if (typeof after !== 'undefined') loaded.after = after;
				if (typeof plugins !== 'undefined') loaded.plugins = plugins;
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
	readonly plugins?: readonly string[];
}

/** The plugins of the plugin source, and the set that applies where a case or a turn names none. */
interface PluginSets {
	readonly known: ReadonlySet<string>;
	readonly fallback: readonly string[];
}

function linkConversation(
	{ id, directory, world, workspace, turns }: LoadedConversation,
	servers: readonly Server[],
	{ known, fallback }: PluginSets,
) {
	const roots = new Map(
		turns.flatMap(({ id: turn, after, plugins }) =>
			typeof after === 'undefined'
				? [[turn, pluginSetOf(`Turn ${id}/${turn}`, plugins, fallback, known)] as const]
				: [],
		),
	);
	// A world names only the servers of the plugins that some root turn of the conversation loads.
	const loaded = [...roots.values()].flat();
	const conversation: Writable<Conversation> = {
		id,
		directory,
		world: resolveWorld(`Conversation ${id}`, world, serversFor(servers, loaded)),
	};
	if (typeof workspace !== 'undefined') conversation.workspace = workspace;

	return linkTurns<LoadedTurn, Turn>(
		id,
		turns,
		({ id: turn, prompt, overrides, plugins }, parent) => {
			const owner = `Turn ${id}/${turn}`;
			const rootSet = roots.get(turn);
			if (typeof rootSet !== 'undefined') {
				return {
					id: turn,
					prompt,
					overrides,
					conversation,
					plugins: rootSet,
				} satisfies Turn;
			}
			if (typeof parent === 'undefined') {
				throw new TypeError(`${owner} has no parent and no plugin set.`);
			}
			if (typeof plugins !== 'undefined') throw new InheritedPluginsError(owner);

			return {
				id: turn,
				prompt,
				overrides,
				conversation,
				parent,
				plugins: parent.plugins,
			} satisfies Turn;
		},
	);
}

/** A world names only the servers of the plugins that its case loads. */
function linkCase(
	{ after, world, workspace, plugins, ...evalCase }: LoadedCase,
	servers: readonly Server[],
	turns: ReadonlyMap<string, Turn>,
	{ known, fallback }: PluginSets,
) {
	const owner = `Case ${evalCase.id}`;
	if (typeof after !== 'undefined') {
		if (typeof plugins !== 'undefined') throw new InheritedPluginsError(owner);

		const continues = continuedTurn(owner, turns, after);
		return {
			...evalCase,
			plugins: continues.plugins,
			world: resolveWorld(owner, world, serversFor(servers, continues.plugins)),
			continues,
		} satisfies Case;
	}

	const set = pluginSetOf(owner, plugins, fallback, known);
	const linked: Writable<Case> = {
		...evalCase,
		plugins: set,
		world: resolveWorld(owner, world, serversFor(servers, set)),
	};
	if (typeof workspace !== 'undefined') linked.workspace = workspace;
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
