import { join } from 'node:path';

import { artifactsDirectory } from '#artifacts.ts';
import { codeDigests, graderSources, judgeDigests, type GraderDigests } from '#grading/index.ts';
import {
	copyPlugins,
	loadPlugins,
	scopeCopy,
	type LoadedSource,
	type Plugin,
	type ScopedCopy,
} from '#plugins/index.ts';
import { ImportRecorder } from '#sources/index.ts';

import {
	discoverSuite,
	type Case,
	type ConfigExport,
	type DiscoveredPlugin,
} from './discover/index.ts';
import { planConversations, type PlannedConversation } from './plan.ts';
import { selectCases } from './select.ts';
import { resolveSettings, type Settings } from './settings.ts';
import { digestStarts } from './starts.ts';

export type { PlannedMessage } from './plan.ts';
export { UnmatchedGlobError } from './select.ts';
export type { HarnessSettings } from './settings.ts';
export type { Start, WorkspaceSource } from './starts.ts';
export type { PlannedConversation, Settings };

/** Where an invocation finds the suite and the plugins. */
export interface SuiteSource {
	/** Project directory, which holds `.ascendo/`. */
	readonly root: string;
	readonly suite: string;
	/** A directory with `.claude-plugin/marketplace.json`, or one plugin. */
	readonly source: string;
}

/** The selected Cases for one Harness with everything that decides which Sessions they need. */
export interface PreparedHarness {
	readonly harness: ConfigExport['harness'][number];
	readonly settings: Settings;
	/** Every plugin of the plugin source with its scope for this harness by name. A session loads the plugins of its set. */
	readonly plugins: ReadonlyMap<string, ScopedCopy>;
	readonly graders: GraderDigests;
	/** Those that this harness runs. */
	readonly cases: readonly Case[];
	readonly conversations: readonly PlannedConversation[];
}

/**
 * What `asc run`, `asc list`, and `asc clean` compute before any session: the plugin source, the
 * discovered suite on the copies of its plugins in `directory`, and the key of each message. All of
 * them thus compute the same keys. It starts no Harness.
 */
export async function prepareSuite(
	{ root, suite, source }: SuiteSource,
	globs: readonly string[],
	directory: string,
) {
	const loaded = await loadPlugins({
		source,
		root,
		reserved: [suite, artifactsDirectory(root)],
	});
	// No harness ID has a plus sign, so that no directory of a harness has this name.
	const {
		config,
		cases: discovered,
		modules,
		plugins,
	} = await discoverCopies(suite, loaded, join(directory, '+plugins'));
	const cases = selectCases(discovered, globs);
	const starts = await digestStarts(modules, cases);
	const { concurrency, judge } = config;
	const checks = codeDigests(graderSources(modules));

	const harnesses = config.harness.map(harness => {
		const settings = resolveSettings(harness, { concurrency, votes: judge.votes });
		const { run } = settings;
		const own = cases.filter(({ harness: set }) => set.has(harness.id));
		const copies = scopedFor(plugins, harness.id);
		return {
			harness,
			settings,
			plugins: copies,
			graders: { codeDigests: checks, judgeDigests: judgeDigests(settings.judge) },
			cases: own,
			conversations: planConversations({ run, plugins: copies, starts }, own),
		} satisfies PreparedHarness;
	});
	return { config, cases, harnesses, sources: loaded.plugins };
}

/** Every copy with its plugin scope for the harness, which discovery checked for every harness of the suite. */
function scopedFor(copies: ReadonlyMap<string, ReadonlyMap<string, ScopedCopy>>, harness: string) {
	return new Map(
		copies.entries().map(([name, byHarness]) => {
			const copy = byHarness.get(harness);
			if (typeof copy !== 'undefined') return [name, copy] as const;
			throw new TypeError(
				`Discovery gave plugin \`${name}\` no plugin scope for the harness \`${harness}\`.`,
			);
		}),
	);
}

/**
 * Copies the plugins and discovers the suite on the copies. The scopes and the digests read the
 * copy, so that an edit of the source during the invocation changes neither. Only this call holds
 * the bytes of the copies. Each copy is hashed once. The copies that it returns keep no bytes.
 */
async function discoverCopies(suite: string, loaded: LoadedSource<Plugin>, directory: string) {
	const copies = await copyPlugins(loaded, directory);
	const { plugins: scoped, ...discovered } = await discoverWithImports(suite, copies);
	const plugins = new Map(
		scoped.values().map(({ plugin: copy, scopes }) => [copy.name, scopeCopy(copy, scopes)]),
	);
	return { ...discovered, plugins };
}

/** Discovery loads every module of the suite, so that the recorder sees each of their imports. */
async function discoverWithImports<Copy extends DiscoveredPlugin>(
	suite: string,
	plugins: readonly Copy[],
) {
	using recorder = new ImportRecorder(suite);
	const { graph: modules } = recorder;
	const discovered = await discoverSuite(suite, plugins, modules);
	return { ...discovered, modules };
}
