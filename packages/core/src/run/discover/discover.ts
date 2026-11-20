import { glob, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

import { test as hasFrontMatter } from '@std/front-matter/test';
import { extract } from '@std/front-matter/yaml';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { groupServerFiles, type ServerFiles } from '#layout.ts';
import { toPosix } from '#posix.ts';
import {
	ConfigModule,
	GraderModule,
	InvalidSuiteFileError,
	JudgeFrontMatter,
	PromptFrontMatter,
	SchemaModule,
	ToolModule,
	WorldModule,
	type WorldExport,
} from '#run/parse.ts';
import { assertSuiteDirectory } from '#suite.ts';

import { groupTaskFiles, type GraderFile, type TaskFiles } from './layout.ts';

const SERVER_FILES = ['servers/*/*.ts', 'servers/*/+search.sql'];

const TASK_FILES = [
	'tasks/*/+prompt.md',
	'tasks/*/+world.ts',
	'tasks/*/+workspace',
	'tasks/*/+graders/*.ts',
	'tasks/*/+graders/*.md',
];

export interface WorldReference {
	readonly task: string;
	readonly server: string;
	readonly kind: 'server' | 'tool' | 'table';
	readonly identifier: string;
}

export class WorldReferenceError extends AscendoError implements WorldReference {
	override readonly name = 'WorldReferenceError';
	readonly task: string;
	readonly server: string;
	readonly kind: WorldReference['kind'];
	readonly identifier: string;

	constructor({ task, server, kind, identifier }: WorldReference) {
		const target = kind === 'server' ? identifier : `${server}.${identifier}`;
		super(`Task ${task}: the world names an unknown ${kind} ${target}.`);
		this.task = task;
		this.server = server;
		this.kind = kind;
		this.identifier = identifier;
	}
}

export async function discoverSuite(suite: string) {
	await assertSuiteDirectory(suite);

	const [serverPaths, taskPaths, { default: config }] = await Promise.all([
		listFiles(suite, SERVER_FILES),
		listFiles(suite, TASK_FILES),
		importModule(suite, '+config.ts', ConfigModule),
	]);

	const [servers, tasks] = await Promise.all([
		Promise.all(
			groupServerFiles(serverPaths).map(async files => await loadServer(suite, files)),
		),
		Promise.all(groupTaskFiles(taskPaths).map(async files => await loadTask(suite, files))),
	]);

	checkWorlds(tasks, servers);
	return { config, servers, tasks };
}

export type Suite = Awaited<ReturnType<typeof discoverSuite>>;

async function listFiles(suite: string, patterns: readonly string[]) {
	return await Array.fromAsync(glob(patterns, { cwd: suite }), path => toPosix(path));
}

async function loadServer(suite: string, { id, schema, search, tools }: ServerFiles) {
	const [exports, statements, loaded] = await Promise.all([
		loadSchema(suite, schema),
		typeof search === 'undefined' ? '' : readFile(join(suite, search), 'utf8'),
		Promise.all(
			tools.map(async ({ name, file }) => {
				const { default: tool } = await importModule(suite, file, ToolModule);
				return { name, tool };
			}),
		),
	]);

	return { id, schema: exports, search: statements, tools: loaded };
}

async function loadSchema(suite: string, file: string | undefined): Promise<SchemaModule> {
	if (typeof file === 'undefined') return {};
	return await importModule(suite, file, SchemaModule);
}

type LoadedServer = Awaited<ReturnType<typeof loadServer>>;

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

	return {
		id,
		prompt: loadedPrompt.body,
		frontMatter: loadedPrompt.frontMatter,
		world: loadedWorld,
		graders: loadedGraders,
		judges: loadedJudges,
		workspace: typeof workspace === 'undefined' ? workspace : join(suite, workspace),
	};
}

type LoadedTask = Awaited<ReturnType<typeof loadTask>>;

async function loadJudge(suite: string, { id, file }: GraderFile) {
	const { frontMatter, body } = await loadMarkdown(suite, file, JudgeFrontMatter);
	return { id, frontMatter, rubric: body };
}

async function loadMarkdown<FrontMatter>(
	suite: string,
	file: string,
	schema: z.ZodType<FrontMatter>,
) {
	const text = await readFile(join(suite, file), 'utf8');
	const { attrs, body } = hasFrontMatter(text, ['yaml'])
		? extract(text)
		: { attrs: {}, body: text };
	return { frontMatter: parseSuiteFile(schema, attrs, file), body: body.trim() };
}

async function loadWorld(suite: string, file: string | undefined): Promise<WorldExport> {
	if (typeof file === 'undefined') return {};

	const { default: world } = await importModule(suite, file, WorldModule);
	return world;
}

function checkWorlds(tasks: readonly LoadedTask[], servers: readonly LoadedServer[]) {
	const byId = new Map(servers.map(server => [server.id, server]));
	for (const { id, world } of tasks) {
		for (const [serverId, { rows, faults }] of Object.entries(world)) {
			const server = byId.get(serverId);
			if (typeof server === 'undefined') {
				throw new WorldReferenceError({
					task: id,
					server: serverId,
					kind: 'server',
					identifier: serverId,
				});
			}

			if (typeof faults !== 'undefined') {
				const tools = new Set(server.tools.map(({ name }) => name));
				for (const tool of Object.keys(faults)) {
					if (!tools.has(tool)) {
						throw new WorldReferenceError({
							task: id,
							server: serverId,
							kind: 'tool',
							identifier: tool,
						});
					}
				}
			}

			if (typeof rows !== 'undefined') {
				for (const table of Object.keys(rows)) {
					if (!(table in server.schema)) {
						throw new WorldReferenceError({
							task: id,
							server: serverId,
							kind: 'table',
							identifier: table,
						});
					}
				}
			}
		}
	}
}

async function importModule<Output>(suite: string, file: string, schema: z.ZodType<Output>) {
	const { href } = pathToFileURL(join(suite, file));
	return parseSuiteFile(schema, await import(href), file);
}

/** The only place where user input enters core, so that nothing downstream handles unparsed values. */
function parseSuiteFile<Output>(schema: z.ZodType<Output>, value: unknown, file: string) {
	try {
		return schema.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) throw new InvalidSuiteFileError(file, error);
		throw error;
	}
}
