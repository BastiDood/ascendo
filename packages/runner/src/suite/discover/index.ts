import { glob } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { toPosix } from '@ascendo/adapter/paths';
import { SchemaModule, type DatabaseProvider } from '@ascendo/core/database';
import type { PluginFiles } from '@ascendo/core/harness';
import type { UnknownRecord, Writable } from 'type-fest';
import { z } from 'zod';

import { ServerDatabase } from '#database/index.ts';
import { assertSuiteDirectory } from '#inventory/directory.ts';
import { groupServerFiles, SERVER_FILES, type ServerFiles } from '#inventory/servers.ts';
import { parseFrontMatter, resolveScopes, splitFrontMatter } from '#plugins/index.ts';
import { forEachInPool } from '#pool/index.ts';
import {
	digestDatabase,
	digestServer,
	HandlerModule,
	listTools,
	ResourcesModule,
	ToolModule,
	type DigestedServer,
	type Server,
} from '#servers/index.ts';
import type { ModuleGraph } from '#sources/index.ts';

import { MissingAdapterError } from './adapters.ts';
import type { Case, ContinuingCase, RootCase } from './cases/case.ts';
import { parentGradingOf } from './cases/groups.ts';
import { groupCaseFiles, type CaseFiles, type GraderFile } from './cases/index.ts';
import { linkCases } from './cases/links.ts';
import { graderSetOf, startOf, type RootState } from './cases/shape.ts';
import { resolveTriggers, type PluginScopes } from './cases/triggers.ts';
import { checkHarnessIds, judgesOf, type HarnessSection } from './harnesses.ts';
import {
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
	parsePrompt,
	WorldModule,
} from './parse/index.ts';
import {
	checkFakes,
	scopesOf,
	pluginSetOf,
	UnknownPluginError,
	type DeclaringPlugin,
} from './plugins.ts';
import { checkGraderDatabases, selectServers, type ServerSelection } from './servers.ts';
import { resolveWorld } from './worlds.ts';

const CASE_FILES = [
	'+cases/**/+prompt.md',
	'+cases/**/+config.ts',
	'+cases/**/+world.ts',
	'+cases/**/+workspace',
	'+cases/**/+graders/*.ts',
	'+cases/**/+graders/*.md',
];

/** A workspace is data. A file in it thus never belongs to the suite, whatever its name. */
const WORKSPACE_FILES = '**/+workspace/**';

/** A plugin of the source with the one snapshot of its bytes that the scope of every harness reads. */
export interface DiscoveredPlugin extends DeclaringPlugin {
	readonly contents: PluginFiles;
}

/**
 * Every reference of the suite is resolved here, so that nothing downstream looks a name up. Returns
 * each plugin with its resolved plugin scope for each harness, which the keys and the observations
 * use. `modules` must record the imports of the suite, which the digests of the Fake Servers cover.
 */
export async function discoverSuite<Plugin extends DiscoveredPlugin>(
	suite: string,
	plugins: readonly Plugin[],
	modules: ModuleGraph,
) {
	await assertSuiteDirectory(suite);

	const [serverPaths, casePaths, { default: config }] = await Promise.all([
		globSuite(suite, SERVER_FILES),
		globSuite(suite, CASE_FILES),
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
	const [cases, ...loaded] = await Promise.all([
		loadCases(suite, defaults, casePaths),
		...serverFiles.values().map(async files => await loadServer(suite, files, config.database)),
	]);

	// Every module of the suite has loaded. The graph thus holds each of their imports.
	const database = digestDatabase(config.database);
	const servers = await Promise.all(
		loaded.map(async server => {
			const listing = listTools(server.tools);
			const digests = await digestServer(modules, suite, server, {
				catalog: listing,
				database,
			});
			return Object.assign(server, digests, { listing }) satisfies DigestedServer;
		}),
	);

	const names = plugins.map(({ name }) => name);
	const known = new Set(names);
	// A plugin can have the name of an inherited property, such as `constructor`.
	const declaredReads = new Map(Object.entries(config.dangerouslyDeclaredReads));
	const unknown = declaredReads.keys().find(name => !known.has(name));
	if (typeof unknown !== 'undefined') {
		throw new UnknownPluginError('`dangerouslyDeclaredReads` of `+config.ts`', unknown);
	}

	const resolved = plugins.map(plugin => {
		const { name, contents } = plugin;
		const own = scopesOf(contents, harnesses);
		const scopes = resolveScopes(contents, own, declaredReads.get(name));
		return { plugin, scopes };
	});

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
		scopes: new Map(resolved.map(({ plugin: { name }, scopes }) => [name, scopes])),
	};

	const linked = linkCases<RootState, LoadedCases[number], Case>(
		{ begin: beginCase.bind(null, links), follow: followCase.bind(null, links) },
		cases,
	);
	const used = new Set<string>();
	for (const subject of linked) {
		checkGraderDatabases(`Case \`${subject.id}\``, subject);
		for (const plugin of subject.plugins) used.add(plugin);
	}

	checkFakes(used, new Set(servers.values().map(({ id }) => id)), plugins);

	return { config, servers, cases: linked, plugins: resolved };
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
		database: new ServerDatabase(adapter),
		id,
		schema: exports,
		tools: loaded,
	};
	if (typeof schema !== 'undefined') {
		if (typeof adapter === 'undefined') {
			throw new MissingAdapterError(`Server \`${id}\` has a \`+schema.ts\``);
		}
		server.ddl = async () => await adapter.ddl(exports);
	}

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
	return loaded.map(({ graders, judges, promptFile, fields, ...entry }) => {
		const { role, triggers } = fields;
		const effective = inheritGrading(parentGrading(entry.id), fields, promptFile);
		const resolved = resolveGraders(effective, graders, judges);
		return Object.assign(entry, { role, triggers }, graderSetOf(entry.id, resolved));
	});
}

type LoadedCase = Awaited<ReturnType<typeof loadCase>>;

async function loadCase(
	suite: string,
	{ id, prompt, world, workspace, graders, judges }: CaseFiles,
	{ harnesses, judgeHarnesses }: Pick<CaseDefaults, 'harnesses' | 'judgeHarnesses'>,
) {
	const [{ fields, overrides, body, selected }, loadedWorld, loadedGraders, loadedJudges] =
		await Promise.all([
			loadMarkdown(suite, prompt, parsePrompt, harnesses),
			typeof world === 'undefined' ? world : loadWorld(suite, world),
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

	return {
		id,
		directory: join(suite, '+cases', id),
		harness: selected,
		prompt: body,
		overrides,
		fields,
		start: startOf(id, fields, {
			world: loadedWorld,
			workspace: typeof workspace === 'undefined' ? workspace : join(suite, workspace),
		}),
		promptFile: prompt,
		graders: loadedGraders,
		judges: loadedJudges,
	};
}

async function loadWorld(suite: string, file: string) {
	const { default: world } = await importModule(suite, file, WorldModule);
	return world;
}

async function loadJudge(
	suite: string,
	{ id, file }: GraderFile,
	harnesses: readonly HarnessSection[],
) {
	const {
		fields: { harness: _harness, ...frontMatter },
		overrides,
		body,
	} = await loadMarkdown(suite, file, attributes => JudgeFields.parse(attributes), harnesses);
	return { id, frontMatter, overrides, rubric: body, file };
}

/** Validate file fields before checking each named Harness against its own override schema. */
async function loadMarkdown<Fields extends { readonly harness?: HarnessSelection }>(
	suite: string,
	file: string,
	parse: (attributes: UnknownRecord) => Fields,
	harnesses: readonly HarnessSection[],
) {
	// The split turns CRLF into LF. A CRLF checkout must give the agent, the judges, and the session keys the same text.
	const { yaml, body } = splitFrontMatter(await importText(suite, file));
	const attrs = parseSuiteFile(file, () => parseFrontMatter(yaml));
	const fields = parseSuiteFile(file, () => parse(attrs));
	const { selected, overrides } = await resolveHarnesses(file, fields.harness, harnesses);
	return { fields, selected, overrides, body: body.trim() };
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

type LoadedStart = LoadedCases[number];

/** A root Case resolves its Plugin Set and its World. */
function beginCase(
	links: Links,
	{ start: _start, ...loaded }: LoadedStart,
	{ session, world, workspace }: RootState,
) {
	const owner = `Case \`${loaded.id}\``;
	const set = pluginSetOf(owner, links.fallback, links.known, session.plugins);
	const servers = selectServers(owner, links.servers, session.servers);
	const root: Writable<RootCase> = {
		...loaded,
		plugins: set,
		triggers: triggersOf(links, loaded, set),
		world: resolveWorld(owner, world, servers, links.database),
	};
	if (typeof workspace !== 'undefined') root.workspace = workspace;
	return root;
}

/** A Case with `after` has the Plugin Set and the World of the one before it. */
function followCase(links: Links, { start: _start, ...loaded }: LoadedStart, before: Case) {
	const { plugins, world } = before;
	const triggers = triggersOf(links, loaded, plugins);
	return { ...loaded, plugins, triggers, after: before, world } satisfies ContinuingCase;
}

function triggersOf(
	{ scopes }: Links,
	{ id, triggers, harness }: Pick<LoadedStart, 'id' | 'triggers' | 'harness'>,
	set: readonly string[],
) {
	return resolveTriggers(`Case \`${id}\``, triggers, { scopes, harnesses: harness }, set);
}

export {
	conversationOf,
	gradersOf,
	type CaseGraders,
	type Judge,
	type NamedGrader,
} from './cases/case.ts';
export type { Case };

export type { ConfigExport, GraderExport, JudgeFrontMatter } from './parse/index.ts';

export { InvalidOverridesError } from './parse/index.ts';

export type { ServerStart } from './worlds.ts';

export { triggersFor, type DeclaredTriggers, type HarnessTrigger } from './cases/triggers.ts';

interface CaseDefaults {
	readonly harnesses: readonly HarnessSection[];
	readonly judgeHarnesses: readonly HarnessSection[];
	readonly grading: GradingDefaults;
}

/**
 * What links the Cases: the plugins of the plugin source, the set that applies where
 * a Case names none, the fake servers of the suite, the database adapter that seeds the
 * worlds, and the scope of each plugin for each harness. The scopes resolve the triggers.
 */
interface Links {
	readonly known: ReadonlySet<string>;
	readonly fallback: readonly string[];
	readonly servers: ServerSelection<DigestedServer>;
	readonly database: DatabaseProvider | undefined;
	readonly scopes: PluginScopes;
}

const TextModule = z.object({ default: z.string() });
