import type { Dirent } from 'node:fs';
import { readdir, readFile, realpath, stat } from 'node:fs/promises';
import { basename, dirname, join, parse, relative } from 'node:path';

import { posixBelow, toPosix } from '#posix.ts';
import { ifExists } from '#run/files.ts';

import { patternsOf, rulesFor, type IgnoreRules } from './rules.ts';

export interface Project {
	/** The project directory, which holds `.ascignore`. */
	readonly root: string;
	/** The directories of Ascendo, which are never part of a plugin. */
	readonly reserved: readonly string[];
}

/** What a plugin consists of, as POSIX paths below it. */
export interface ListedFiles {
	/** The files that change what a session does. */
	readonly files: readonly string[];
	/** The ignored directories of installed packages, from which the files can import. */
	readonly packages: readonly string[];
}

/**
 * The files of `plugin` that neither Git nor `.ascignore` ignores. Every `.gitignore` from the
 * repository down applies, without a call of Git.
 */
export async function listPluginFiles(source: string, { root: project, reserved }: Project) {
	// Another case of a path can open the same directory, so each one takes its spelling on disk.
	const [plugin, root, ...excluded] = await Promise.all([
		realpath(source),
		realpath(project),
		...reserved.map(async directory => await ifExists(async () => await realpath(directory))),
	]);

	const isInProject = typeof posixBelow(root, plugin) !== 'undefined';
	const top = (await repositoryOf(plugin)) ?? (isInProject ? root : plugin);
	const [outer, own] = await Promise.all([
		Promise.all(
			directoriesFrom(top, plugin).map(
				async directory => await readPatterns(join(directory, '.gitignore')),
			),
		),
		isInProject ? readPatterns(join(root, '.ascignore')) : [],
	]);
	const rules = rulesFor(keyOf(plugin), { outer: outer.flat(), own });

	const skipped = excluded.filter(directory => typeof directory !== 'undefined');
	const entries = await walk(plugin, rules, [plugin, ...skipped]);
	const { file = [], packages = [] } = Object.groupBy(entries, ({ kind }) => kind);
	return {
		files: file.map(({ path }) => toPosix(relative(plugin, path))),
		packages: packages.map(({ path }) => toPosix(relative(plugin, path))),
	} satisfies ListedFiles;
}

/** The directories from `top` down to the parent of `path`. */
function directoriesFrom(top: string, path: string) {
	const ancestors: string[] = [];
	for (let directory = path; directory !== top;) {
		directory = dirname(directory);
		ancestors.push(directory);
	}
	return ancestors.reverse();
}

/** The closest directory at or above `directory` that has a `.git`; a worktree has a file there. */
async function repositoryOf(directory: string): Promise<string | undefined> {
	const git = await ifExists(async () => await stat(join(directory, '.git')));
	if (typeof git !== 'undefined') return directory;

	const parent = dirname(directory);
	if (parent !== directory) return await repositoryOf(parent);
}

/** Enters no directory of `skipped`: the reserved ones, and those above, so that a cycle of links ends. */
async function walk(
	directory: string,
	inherited: IgnoreRules,
	skipped: readonly string[],
): Promise<Entry[]> {
	const [patterns, entries] = await Promise.all([
		readPatterns(join(directory, '.gitignore')),
		readdir(directory, { withFileTypes: true }),
	]);
	const rules = inherited.extend(patterns);

	const found = await Promise.all(
		entries.map(async (entry): Promise<Entry[]> => {
			const child = join(directory, entry.name);
			const key = keyOf(child);
			const target = await targetOf(entry);
			if (target?.isFile() === true) {
				return rules.ignoresFile(key) ? [] : [{ kind: 'file', path: child }];
			}
			if (target?.isDirectory() !== true) return [];
			if (rules.ignoresDirectory(key)) {
				return basename(child) === 'node_modules'
					? [{ kind: 'packages', path: child }]
					: [];
			}

			const real = await realpath(child);
			return skipped.includes(real) ? [] : await walk(child, rules, [...skipped, real]);
		}),
	);
	return found.flat();
}

async function readPatterns(file: string) {
	const text = await ifExists(async () => await readFile(file, 'utf8'));
	return typeof text === 'undefined' ? [] : patternsOf(text, keyOf(dirname(file)));
}

/** The path that the rules match: every ignore file lies below the root of the file system. */
function keyOf(path: string) {
	const { root } = parse(path);
	return toPosix(relative(root, path));
}

/** A harness follows a link, so a link counts as its target; a broken link has none. */
async function targetOf(entry: Dirent) {
	return entry.isSymbolicLink()
		? await ifExists(async () => await stat(join(entry.parentPath, entry.name)))
		: entry;
}

interface Entry {
	readonly kind: 'file' | 'packages';
	readonly path: string;
}
