import { isInert } from '@ascendo/adapter/plugin';
import type { Activation, Excerpt, ExcerptId, PluginScope } from '@ascendo/core/harness';

import { matchesOf } from '#plugins/patterns.ts';

/** Each key with the IDs of the dependencies that it stands for. */
export type DependencyIds = ReadonlyMap<string, readonly ExcerptId[]>;

/** What a harness brings into a session together with an excerpt that a name invokes. */
export interface Loaded {
	readonly kind: Activation['kind'];
	/** The first name by which the harness invokes the excerpt within its plugin. */
	readonly name: string;
	/** The IDs of the excerpt and of everything that it includes. The surface digest covers any that is left out. */
	readonly dependencies: ReadonlySet<ExcerptId>;
	/** One of them runs code that no record of the session shows. */
	readonly executes: boolean;
}

/** The on-demand excerpts of one plugin. An edit of one reruns only the Cases that use it. */
export interface Dependencies {
	/** The on-demand excerpts of each file. The surface digest covers any other file. */
	readonly byPath: DependencyIds;
	/** The on-demand files that no name invokes. Only a path leads to one. */
	readonly files: ReadonlyMap<string, ExcerptId>;
	/** By each excerpt that a name invokes. */
	readonly byExcerpt: ReadonlyMap<ExcerptId, Loaded>;
	/** The excerpts that running each declared program can read. */
	readonly programs: DependencyIds;
	/** The excerpts that the hooks of each event can read. */
	readonly events: DependencyIds;
}

interface ReadingScope extends Pick<PluginScope, 'excerpts'> {
	/** Null for an opaque plugin. Its code declares nothing. */
	readonly code: DeclaredCode | null;
}

/** What the declared code of a plugin reaches. */
interface DeclaredCode {
	/** The files that each program reads. */
	readonly closures: ReachedFiles;
	/** The files that the hooks of each event read. */
	readonly events: ReachedFiles;
}

type ReachedFiles = ReadonlyMap<string, ReadonlySet<string>>;

const NO_READS: ReachedFiles = new Map<string, ReadonlySet<string>>();

/** The dependencies of a plugin under the scope of one harness with everything that leads to them. */
export function dependenciesOf(plugin: string, { excerpts, code }: ReadingScope) {
	const byPath = new Map<string, ExcerptId[]>();
	const activations = new Map<ExcerptId, Activation>();
	for (const { path, part, activation } of excerpts) {
		const id = `${plugin}:${part}:${path}` satisfies ExcerptId;

		if (typeof activation !== 'undefined') {
			activations.set(id, activation);
			if (activation.surface) continue;
		}
		byPath.getOrInsertComputed(path, () => []).push(id);
	}

	const { closures = NO_READS, events = NO_READS } = code ?? {};

	return {
		byPath,
		files: filesOf(plugin, excerpts),
		byExcerpt: new Map(
			activations.entries().map(
				([
					id,
					{
						kind,
						names: [name],
					},
				]) => [id, { kind, name, ...loadedWith(plugin, id, activations) }],
			),
		),
		programs: reachedIn(closures, byPath),
		events: reachedIn(events, byPath),
	} satisfies Dependencies;
}

/** The on-demand files of a plugin that no name invokes by their paths. */
export function filesOf(plugin: string, excerpts: readonly Excerpt[]) {
	const files = new Map<string, ExcerptId>();
	for (const { path, part, activation } of excerpts) {
		if (typeof activation === 'undefined') files.set(path, `${plugin}:${part}:${path}`);
	}
	return files;
}

/** Files of one plugin by a pattern in the syntax of `.gitignore`. */
export interface FilePattern {
	readonly plugin: string;
	readonly pattern: string;
}

/** The IDs among `ids` of the files that the pattern matches. The plugin need not have them anymore. */
export function* filesAmong(ids: Iterable<string>, { plugin, pattern }: FilePattern) {
	const prefix = `${plugin}:file:`;
	const paths = Iterator.from(ids)
		.filter(id => id.startsWith(prefix))
		.map(id => id.slice(prefix.length));
	for (const path of matchesOf(pattern, paths)) yield `${prefix}${path}`;
}

const NO_IDS: readonly ExcerptId[] = [];

/**
 * What a session depends on that used the file. A program reads what its declaration lists. Absent for a
 * file that is not inert and that no declaration covers. It can read any file of any plugin.
 */
export function readsOf(
	path: string,
	{ byPath, programs }: Pick<Dependencies, 'byPath' | 'programs'>,
) {
	return isInert(path) ? (byPath.get(path) ?? NO_IDS) : programs.get(path);
}

/** An agent preloads skills. Whoever loads the agent thus depends on each of them. */
function loadedWith(
	plugin: string,
	excerpt: ExcerptId,
	activations: ReadonlyMap<ExcerptId, Activation>,
) {
	const reached = new Set([excerpt]);
	const dependencies = new Set<ExcerptId>();
	let executes = false;
	// A set yields the members that it gains during iteration. A cycle thus ends where it began.
	for (const id of reached) {
		const activation = activations.get(id);
		if (typeof activation === 'undefined') throw new TypeError(`No name invokes \`${id}\`.`);
		if (!activation.surface) dependencies.add(id);
		executes ||= activation.executes;
		for (const key of activation.includes) reached.add(`${plugin}:${key}`);
	}
	return { dependencies, executes };
}

function reachedIn(reaches: ReachedFiles, byPath: DependencyIds) {
	return new Map(
		reaches.entries().map(([key, paths]) => {
			const reached = paths.values().reduce<ExcerptId[]>((ids, path) => {
				const own = byPath.get(path);
				if (typeof own !== 'undefined') ids.push(...own);
				return ids;
			}, []);
			return [key, reached];
		}),
	) satisfies DependencyIds;
}

/** The plugin of an excerpt and the path of its file. A path can hold a colon. */
export function locationOf(id: ExcerptId) {
	const plugin = id.indexOf(':');
	const part = id.indexOf(':', plugin + 1);
	return { plugin: id.slice(0, plugin), path: id.slice(part + 1) };
}
