import { glob } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { toPosix } from '@ascendo/adapter/paths';
import { AscendoError } from '@ascendo/core';
import { SchemaModule, type DatabaseProvider } from '@ascendo/core/database';
import type { PluginFiles } from '@ascendo/core/harness';
import type { UnknownRecord, Writable } from 'type-fest';
import { z } from 'zod';

import { ServerDatabase } from '#run/database.ts';
import { parseFrontMatter, resolveScopes, splitFrontMatter } from '#run/plugin/index.ts';
import { forEachInPool } from '#run/pool/index.ts';
import type { Role } from '#run/role.ts';
import { HandlerModule, ResourcesModule, ToolModule, type Server } from '#run/servers/index.ts';
import type { Overrides } from '#run/settings.ts';
import { assertSuiteDirectory } from '#suite/directory.ts';
import { groupServerFiles, SERVER_FILES, type ServerFiles } from '#suite/servers.ts';

import { checkAdapters } from './adapters.ts';
import { groupCaseFiles } from './cases.ts';
import {
	continuedTurn,
	groupConversationFiles,
	linkTurns,
	turnHarnesses,
	turnKey,
} from './conversations.ts';
import { parentGradingOf } from './groups.ts';
import { checkHarnessIds, judgesOf, type HarnessSection } from './harnesses.ts';
import type { PromptFiles, GraderFile } from './layout.ts';
import {
	AssertionModule,
	AssertionJudgeFields,
	ConfigModule,
	GraderModule,
	GroupConfigModule,
	type HarnessSelection,
	parseSuiteFile,
	resolveHarnesses,
	JudgeFields,
	inheritGrader,
	inheritGrading,
	inheritJudge,
	type GradingDefaults,
	type JudgeFrontMatter,
	parsePrompt,
	parseTurn,
	WorldModule,
	type GraderExport,
	type WorldExport,
} from './parse.ts';
import {
	checkFakes,
	scopesOf,
	pluginSetOf,
	UnknownPluginError,
	type DeclaringPlugin,
} from './plugins.ts';
import { checkGraderDatabases, selectServers, type ServerSelection } from './servers.ts';
import { resolveTriggers, type DeclaredTriggers, type PluginScopes } from './triggers.ts';
import { resolveWorld, type ServerStart } from './worlds.ts';

const CASE_FILES = [
	'+cases/**/+prompt.md',
	'+cases/**/+config.ts',
	'+cases/**/+world.ts',
	'+cases/**/+workspace',
	'+cases/**/+graders/*.ts',
	'+cases/**/+graders/*.md',
];

const CONVERSATION_FILES = [
	'+conversations/*/*/+prompt.md',
	'+conversations/*/*/+graders/*.ts',
	'+conversations/*/*/+graders/*.md',
	'+conversations/*/+world.ts',
	'+conversations/*/+workspace',
];

/** A workspace is data. A file in it thus never belongs to the suite, whatever its name. */
const WORKSPACE_FILES = '**/+workspace/**';

/** A continued case starts from what its turn left. A start of its own would thus be ignored. */
export class CaseStartStateError extends AscendoError {
	override readonly name = 'CaseStartStateError';
	readonly case: string;

	constructor(evalCase: string) {
		super(
			`Case \`${evalCase}\` continues a turn. It cannot have a \`+world.ts\` or a \`+workspace/\`.`,
		);
		this.case = evalCase;
	}
}

export interface Rubric {
	readonly id: string;
	readonly frontMatter: Pick<JudgeFrontMatter, 'votes'>;
	readonly overrides: Overrides;
	readonly rubric: string;
}

export interface Judge extends Rubric {
	readonly frontMatter: JudgeFrontMatter;
}

export interface CodeCheck {
	readonly id: string;
	readonly grader: Pick<GraderExport, 'check' | 'cache'>;
}

export interface NamedGrader extends CodeCheck {
	readonly grader: GraderExport;
}

export interface Conversation {
	readonly id: string;
	readonly directory: string;
	readonly workspace?: string;
}

export interface Turn {
	readonly directory: string;
	readonly graders: readonly CodeCheck[];
	readonly judges: readonly Rubric[];
	readonly id: string;
	readonly prompt: string;
	/** The skills and agents of the plugins that the plugin recording should fire. */
	readonly triggers: DeclaredTriggers;
	readonly overrides: Overrides;
	readonly conversation: Conversation;
	readonly parent?: Turn;
	/** The plugins that the plugin condition loads, sorted; a child turn loads the plugins of its parent. */
	readonly plugins: readonly string[];
	/**
	 * The world of the conversation for each server that the sessions get. The servers keep suite
	 * order. A child turn gets the servers of its parent.
	 */
	readonly world: readonly ServerStart<Server>[];
}

export interface Case {
	readonly id: string;
	readonly directory: string;
	readonly prompt: string;
	readonly overrides: Overrides;
	readonly role: Role;
	/** The skills and agents of the plugins that every plugin run should fire. */
	readonly triggers: DeclaredTriggers;
	/**
	 * The world for each server that the sessions get. The servers keep suite order. A continued case
	 * gets the servers of its turn.
	 */
	readonly world: readonly ServerStart<Server>[];
	readonly workspace?: string;
	readonly graders: readonly NamedGrader[];
	/** In Grader ID order for the Case definition. */
	readonly judges: readonly Judge[];
	readonly continues?: Turn;
	/** The plugins that the plugin condition loads, sorted; a continued case loads the plugins of its turn. */
	readonly plugins: readonly string[];
	/** The IDs of the Harnesses that run this Case. */
	readonly harness: ReadonlySet<string>;
}

/** A plugin of the source with the one snapshot of its bytes that the scope of every harness reads. */
export interface DiscoveredPlugin extends DeclaringPlugin {
	readonly contents: PluginFiles;
}

/**
 * Every reference of the suite is resolved here, so that nothing downstream looks a name up. Returns
 * the resolved plugin scope of each plugin for each harness, which the keys and the observations use.
 */
export async function discoverSuite(suite: string, plugins: readonly DiscoveredPlugin[]) {
	await assertSuiteDirectory(suite);

	const [serverPaths, casePaths, conversationPaths, { default: config }] = await Promise.all([
		globSuite(suite, SERVER_FILES),
		globSuite(suite, CASE_FILES),
		globSuite(suite, CONVERSATION_FILES),
		importModule(suite, '+config.ts', ConfigModule),
	]);

	const harnesses = config.harness;
	checkHarnessIds(harnesses);
	const defaults = {
		harnesses,
		judgeHarnesses: judgesOf(harnesses),
		grading: { grader: config.grader, judge: config.judge },
	};

	const serverFiles = groupServerFiles(serverPaths);
	const [cases, conversations, ...servers] = await Promise.all([
		loadCases(suite, defaults, casePaths),
		loadConversations(suite, defaults, conversationPaths),
		...serverFiles.values().map(async files => await loadServer(suite, files, config.database)),
	]);
	checkAdapters(servers, config.database);

	const names = plugins.map(({ name }) => name);
	const known = new Set(names);
	const { dangerouslyDeclaredReads } = config;
	const unknown = Object.keys(dangerouslyDeclaredReads).find(name => !known.has(name));
	if (typeof unknown !== 'undefined') {
		throw new UnknownPluginError('`dangerouslyDeclaredReads` of `+config.ts`', unknown);
	}

	const scopes = new Map(
		plugins.values().map(({ name, contents }) => {
			const own = scopesOf(contents, harnesses);
			return [name, resolveScopes(contents, own, dangerouslyDeclaredReads[name])];
		}),
	);

	const links = {
		known,
		fallback: pluginSetOf('`+config.ts`', names, known, config.session.plugins),
		servers: selectServers(
			'`+config.ts`',
			{
				suite: servers,
				set: servers,
			},
			config.session.servers,
		),
		database: config.database,
		scopes,
	};

	const running = turnHarnesses(
		conversations,
		cases.values().map(({ harness, frontMatter: { after } }) => ({ harness, after })),
	);
	const turns = new Map(
		conversations
			.values()
			.flatMap(conversation =>
				linkConversation(conversation, links, running).map(
					turn => [turnKey(turn), turn] as const,
				),
			),
	);
	const linked = cases.map(evalCase => linkCase(evalCase, turns, links));
	const used = new Set<string>();
	for (const subject of linked) {
		checkGraderDatabases(`Case \`${subject.id}\``, subject);
		for (const plugin of subject.plugins) used.add(plugin);
	}

	for (const [key, turn] of turns) {
		checkGraderDatabases(`Turn \`${key}\``, turn);
		for (const plugin of turn.plugins) used.add(plugin);
	}

	checkFakes(used, new Set(servers.values().map(({ id }) => id)), plugins);

	return { config, servers, cases: linked, scopes };
}

async function globSuite(suite: string, patterns: readonly string[]) {
	return await Array.fromAsync(glob(patterns, { cwd: suite, exclude: [WORKSPACE_FILES] }), path =>
		toPosix(path),
	);
}

async function loadServer(
	suite: string,
	{ id, schema, sql, tools, resources }: ServerFiles,
	adapter: DatabaseProvider | undefined,
) {
	const [exports, source, catalog, ...loaded] = await Promise.all([
		typeof schema === 'undefined' ? {} : importModule(suite, schema, SchemaModule),
		typeof sql === 'undefined' ? sql : importText(suite, sql),
		typeof resources === 'undefined'
			? resources
			: importModule(suite, resources, ResourcesModule),
		...tools.values().map(async ({ name, manifest, handler }) => {
			const [definition, implementation] = await Promise.all([
				importModule(suite, manifest, ToolModule),
				importModule(suite, handler, HandlerModule),
			]);
			return {
				name,
				manifest,
				handler,
				tool: { ...definition.default.manifest, handler: implementation.default },
			};
		}),
	]);

	const server: Writable<Server> = {
		database: new ServerDatabase(exports, adapter),
		id,
		schema: exports,
		stateful: typeof schema !== 'undefined',
		tools: loaded,
	};
	const statements = source?.trim();
	if (typeof statements !== 'undefined' && statements !== '') server.sql = statements;
	if (typeof catalog !== 'undefined') server.resources = catalog.default;

	return server;
}

type LoadedCases = Awaited<ReturnType<typeof loadCases>>;

async function loadCases(suite: string, defaults: CaseDefaults, paths: readonly string[]) {
	const { cases, groups } = groupCaseFiles(paths);
	const loaded: LoadedCase[] = [];
	const [, ...overrides] = await Promise.all([
		forEachInPool(cases.entries(), async ([index, files]) => {
			loaded[index] = await loadCase(suite, files, defaults);
		}),
		...groups.entries().map(async ([id, file]) => {
			const { default: config } = await importModule(suite, file, GroupConfigModule);
			return [id, config] as const;
		}),
	]);

	const parentGrading = parentGradingOf(defaults.grading, new Map(overrides));
	return loaded.map(({ graders, judges, promptFile, ...entry }) => {
		const effective = inheritGrading(parentGrading(entry.id), entry.frontMatter, promptFile);
		return Object.assign(entry, resolveGraders(effective, graders, judges));
	});
}

type LoadedCase = Awaited<ReturnType<typeof loadCase>>;

async function loadCase(
	suite: string,
	{ id, prompt, world, workspace, graders, judges }: PromptFiles,
	{ harnesses, judgeHarnesses }: Pick<CaseDefaults, 'harnesses' | 'judgeHarnesses'>,
) {
	const [{ frontMatter, overrides, body, selected }, loadedWorld, loadedGraders, loadedJudges] =
		await Promise.all([
			loadMarkdown(suite, prompt, parsePrompt, harnesses),
			loadWorld(suite, world),
			Promise.all(
				graders.values().map(async ({ id, file }) => {
					const { default: grader } = await importModule(suite, file, GraderModule);
					return { id, grader, file };
				}),
			),
			Promise.all(
				judges.values().map(async judge => await loadJudge(suite, judge, judgeHarnesses)),
			),
		]);

	const hasStartState = typeof world !== 'undefined' || typeof workspace !== 'undefined';
	if (typeof frontMatter.after !== 'undefined' && hasStartState) {
		throw new CaseStartStateError(id);
	}

	return {
		id,
		directory: join(suite, '+cases', id),
		harness: selected,
		prompt: body,
		overrides,
		frontMatter,
		world: loadedWorld,
		workspace: typeof workspace === 'undefined' ? workspace : join(suite, workspace),
		promptFile: prompt,
		graders: loadedGraders,
		judges: loadedJudges,
	};
}

interface LoadedConversation extends Conversation {
	world: WorldExport;
	readonly turns: LoadedTurn[];
}

async function loadConversations(suite: string, defaults: CaseDefaults, paths: readonly string[]) {
	const loaded: LoadedConversation[] = [];

	if (paths.length === 0) return loaded;

	const reads = conversationReads(suite, paths, loaded);
	await forEachInPool(reads, async ({ conversation, turn, world, index }) => {
		if (typeof turn === 'undefined') {
			conversation.world = await loadWorld(suite, world);
			return;
		}

		conversation.turns[index] = await loadTurn(suite, turn, defaults);
	});
	return loaded;
}

// One pool serves every conversation. Discovery order must survive out-of-order reads.
function* conversationReads(suite: string, paths: readonly string[], loaded: LoadedConversation[]) {
	for (const { id, workspace, world, turns } of groupConversationFiles(paths)) {
		const conversation: Writable<LoadedConversation> = {
			id,
			directory: join(suite, '+conversations', id),
			world: {},
			turns: [],
		};
		if (typeof workspace !== 'undefined') conversation.workspace = join(suite, workspace);
		loaded.push(conversation);

		if (typeof world !== 'undefined') yield { conversation, world };
		for (const [index, turn] of turns.entries()) yield { conversation, index, turn };
	}
}

async function loadWorld(suite: string, file: string | undefined) {
	const empty: WorldExport = {};

	if (typeof file === 'undefined') return empty;

	const { default: world } = await importModule(suite, file, WorldModule);
	return world;
}

type LoadedTurn = Awaited<ReturnType<typeof loadTurn>>;

/** The turn keeps the union of its front matter. It thus continues a turn exactly when it sets `after`. */
async function loadTurn(
	suite: string,
	{ id, prompt, graders, judges }: PromptFiles,
	{ harnesses, judgeHarnesses, grading }: CaseDefaults,
) {
	const [{ frontMatter, overrides, body }, checks, rubrics] = await Promise.all([
		loadMarkdown(suite, prompt, parseTurn, harnesses),
		Promise.all(
			graders.map(async ({ id, file }) => {
				const { default: grader } = await importModule(suite, file, AssertionModule);
				return { id, grader };
			}),
		),
		Promise.all(
			judges.map(async ({ id, file }) => {
				const { frontMatter, overrides, body } = await loadMarkdown(
					suite,
					file,
					attributes => AssertionJudgeFields.parse(attributes),
					judgeHarnesses,
				);
				return {
					id,
					rubric: body,
					overrides,
					frontMatter: {
						votes: frontMatter.votes ?? grading.judge.votes,
					},
				};
			}),
		),
	]);
	return {
		id,
		prompt: body,
		overrides,
		...frontMatter,
		graders: checks,
		judges: rubrics,
	};
}

async function loadJudge(
	suite: string,
	{ id, file }: GraderFile,
	harnesses: readonly HarnessSection[],
) {
	const { frontMatter, overrides, body } = await loadMarkdown(
		suite,
		file,
		attributes => JudgeFields.parse(attributes),
		harnesses,
	);
	return { id, frontMatter, overrides, rubric: body, file };
}

/** Validate file fields before checking each named Harness against its own override schema. */
async function loadMarkdown<FrontMatter extends { harness?: HarnessSelection }>(
	suite: string,
	file: string,
	parse: (attributes: UnknownRecord) => FrontMatter,
	harnesses: readonly HarnessSection[],
) {
	// The split turns CRLF into LF. A CRLF checkout must give the agent, the judges, and the session keys the same text.
	const { yaml, body } = splitFrontMatter(await importText(suite, file));
	const attrs = parseSuiteFile(file, () => parseFrontMatter(yaml));
	const { harness, ...frontMatter } = parseSuiteFile(file, () => parse(attrs));
	const { selected, overrides } = await resolveHarnesses(file, harness, harnesses);
	return { frontMatter, selected, overrides, body: body.trim() };
}

async function importText(suite: string, file: string) {
	const { default: text } = await importModule(suite, file, TextModule, {
		with: { type: 'text' },
	});
	return text;
}

async function importModule<Output>(
	suite: string,
	file: string,
	schema: z.ZodType<Output>,
	options?: ImportCallOptions,
) {
	const { href } = pathToFileURL(join(suite, file));
	const module: unknown = await import(href, options);
	return parseSuiteFile(file, () => schema.parse(module));
}

function resolveGraders(
	effective: GradingDefaults,
	graders: LoadedCase['graders'],
	judges: LoadedCase['judges'],
) {
	return {
		graders: graders.map(({ id, grader, file }) => ({
			id,
			grader: inheritGrader(effective.grader, grader, file),
		})),
		judges: judges.map(({ file, frontMatter, ...judge }) =>
			Object.assign(judge, { frontMatter: inheritJudge(effective, frontMatter, file) }),
		),
	};
}

function linkConversation(
	{ id, directory, world, workspace, turns }: LoadedConversation,
	{ known, fallback, servers, database, scopes }: Links,
	running: ReadonlyMap<string, ReadonlySet<string>>,
) {
	const conversation: Writable<Conversation> = { id, directory };
	if (typeof workspace !== 'undefined') conversation.workspace = workspace;

	return linkTurns<LoadedTurn, Turn>(
		id,
		({ id, prompt, overrides, session, graders, judges, triggers }, parent) => {
			const path = join(directory, id);
			const key = turnKey({ id, conversation });
			const owner = `Turn \`${key}\``;
			// No Harness runs a Turn that no Case continues.
			const names = { scopes, harnesses: running.get(key) ?? [] };

			if (typeof parent !== 'undefined') {
				return {
					id,
					directory: path,
					graders,
					judges,
					prompt,
					overrides,
					conversation,
					parent,
					triggers: resolveTriggers(owner, triggers, names, parent.plugins),
					plugins: parent.plugins,
					world: parent.world,
				} satisfies Turn;
			}

			const { plugins, servers: chosen } = session ?? {};
			const set = pluginSetOf(owner, fallback, known, plugins);
			return {
				id,
				directory: path,
				graders,
				judges,
				prompt,
				overrides,
				conversation,
				triggers: resolveTriggers(owner, triggers, names, set),
				plugins: set,
				world: resolveWorld(owner, world, selectServers(owner, servers, chosen), database),
			} satisfies Turn;
		},
		turns,
	);
}

function linkCase(
	{
		frontMatter: { role, triggers, after, session },
		world,
		workspace,
		...evalCase
	}: LoadedCases[number],
	turns: ReadonlyMap<string, Turn>,
	{ known, fallback, servers, database, scopes }: Links,
) {
	const owner = `Case \`${evalCase.id}\``;
	const { harness } = evalCase;

	if (typeof after === 'undefined') {
		const { plugins, servers: chosen } = session ?? {};
		const set = pluginSetOf(owner, fallback, known, plugins);
		const linked: Writable<Case> = {
			...evalCase,
			role,
			plugins: set,
			triggers: resolveTriggers(owner, triggers, { scopes, harnesses: harness }, set),
			world: resolveWorld(owner, world, selectServers(owner, servers, chosen), database),
		};
		if (typeof workspace !== 'undefined') linked.workspace = workspace;
		return linked;
	}

	const continues = continuedTurn(owner, turns, after);
	return {
		...evalCase,
		role,
		plugins: continues.plugins,
		triggers: resolveTriggers(
			owner,
			triggers,
			{
				scopes,
				harnesses: harness,
			},
			continues.plugins,
		),
		world: resolveWorld(
			owner,
			world,
			{ suite: servers.suite, set: continues.world.map(({ server }) => server) },
			database,
		),
		continues,
	} satisfies Case;
}

export type { ConfigExport, GraderExport, JudgeFrontMatter } from './parse.ts';

export { InvalidOverridesError } from './parse.ts';

export type { ServerStart } from './worlds.ts';

export { turnKey } from './conversations.ts';

export type { DeclaredTriggers, ExpectedTrigger } from './triggers.ts';

interface CaseDefaults {
	readonly harnesses: readonly HarnessSection[];
	readonly judgeHarnesses: readonly HarnessSection[];
	readonly grading: GradingDefaults;
}

/**
 * What links the cases and the turns: the plugins of the plugin source, the set that applies where
 * a case or a turn names none, the fake servers of the suite, the database adapter that seeds the
 * worlds, and the scope of each plugin for each harness. The scopes resolve the triggers.
 */
interface Links {
	readonly known: ReadonlySet<string>;
	readonly fallback: readonly string[];
	readonly servers: ServerSelection<Server>;
	readonly database: DatabaseProvider | undefined;
	readonly scopes: PluginScopes;
}

const TextModule = z.object({ default: z.string() });
