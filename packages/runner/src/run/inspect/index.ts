import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { once, settleAll } from '@ascendo/adapter/settle';
import { fsum } from 'd3-array';

import {
	cacheDirectory,
	evidenceDirectory,
	KEPT_LOCAL,
	localDirectory,
	resumeDirectory,
} from '#artifacts.ts';
import { ifExists, listFiles, removeTree } from '#run/files.ts';
import { codeDigests, graderSources, judgeDigests } from '#run/grade/index.ts';
import { planConversations } from '#run/plan/index.ts';
import { forEachInPool } from '#run/pool/index.ts';
import { harnessCopies, prepareSuite, type SuiteSource } from '#run/prepare.ts';
import { observationDigests } from '#run/reuse.ts';
import { selectCases } from '#run/select.ts';
import { AgentSettings, resolveSettings } from '#run/settings.ts';
import { digestStarts } from '#run/starts.ts';
import { Store } from '#run/store.ts';
import { TemporaryDirectory } from '#run/temporary.ts';

import {
	keptSessions,
	pendingCases,
	type Inspected,
	type KeptSessions,
	type SessionScope,
} from './reach.ts';
import type { CleanOptions, CleanResult, Measured } from './scopes.ts';

export interface ListOptions extends SuiteSource {
	readonly globs: readonly string[];
}

/** The exclusive checkout lock keeps the store stable throughout the listing. */
export async function listCases({ globs, ...source }: ListOptions) {
	await using temporary = await TemporaryDirectory.create(source.root);
	const { cases, harnesses } = await inspect(source, temporary.path, globs);
	const lists = await Promise.all(harnesses.values().map(async own => await pendingCases(own)));
	const pending = new Set(lists.flat());
	return cases
		.values()
		.filter(({ id }) => pending.has(id))
		.map(({ id }) => id)
		.toArray();
}

/** Deletes what the cleanup names. A team that shares the cache loses it with the next commit. */
export async function clean(options: CleanOptions) {
	await using temporary = new AsyncDisposableStack();
	const cuts = await cutsOf(options, temporary);
	const result = await measureCuts(cuts);
	for (const { apply } of cuts) {
		// oxlint-disable-next-line no-await-in-loop -- one harness at a time bounds the open files
		await apply();
	}

	if (options.kind === 'logs') await TemporaryDirectory.sweep(options.root);
	return result;
}

/** What each cleanup would free. It deletes nothing. */
export async function measure(source: SuiteSource) {
	await using temporary = new AsyncDisposableStack();
	const { root } = source;
	const inspected = await inspectAll(source, temporary);
	return {
		logs: await measureCuts(await logCuts(root)),
		unused: await measureCuts(await sessionCuts(root, inspected, 'unused')),
		superseded: await measureCuts(await sessionCuts(root, inspected, 'superseded')),
		transcripts: await measureCuts(await transcriptCuts(root)),
	} satisfies Measured;
}

/** A deletion that is planned before it happens. */
interface Cut {
	readonly paths: readonly string[];
	readonly sessions: number;
	readonly apply: () => Promise<void>;
}

async function cutsOf(options: CleanOptions, disposables: AsyncDisposableStack) {
	switch (options.kind) {
		case 'logs':
			return await logCuts(options.root);
		case 'transcripts':
			return await transcriptCuts(options.root);
		case 'unused':
		case 'superseded': {
			const inspected = await inspectAll(options, disposables);
			return await sessionCuts(options.root, inspected, options.kind);
		}
	}
}

async function measureCuts(cuts: readonly Cut[]) {
	const sizes = await Promise.all(
		cuts
			.values()
			.flatMap(({ paths }) => paths)
			.map(async path => await sizeOf(path)),
	);
	return {
		sessions: fsum(cuts, ({ sessions }) => sessions),
		bytes: fsum(sizes),
	} satisfies CleanResult;
}

/** Everything below `+local/` that costs no session to rebuild. The parts of deleted sessions count too. */
async function logCuts(root: string) {
	const local = localDirectory(root);
	const names = await ifExists(async () => await readdir(local));
	const paths: string[] = [];
	if (typeof names !== 'undefined') {
		for (const name of names) if (!KEPT_LOCAL.includes(name)) paths.push(join(local, name));
	}

	const orphans = await eachStore(root, async store => await store.listOrphans());
	return [
		// A store moves each orphan to its staging directory first. That directory goes last.
		...orphans,
		{
			paths,
			sessions: 0,
			async apply() {
				await settleAll(
					paths.map(async path => {
						await removeTree(path);
					}),
				);
			},
		},
	];
}

async function transcriptCuts(root: string) {
	return await eachStore(root, async store => await store.listTranscripts());
}

async function eachStore(root: string, list: (store: Store) => Promise<readonly string[]>) {
	const harnesses = await listedHarnesses(root);
	return await Promise.all(
		harnesses.values().map(async harness => {
			const store = new Store(root, harness);
			const paths = await list(store);
			return {
				paths,
				sessions: 0,
				apply: async () => await store.delete(paths),
			} satisfies Cut;
		}),
	);
}

async function inspectAll(source: SuiteSource, disposables: AsyncDisposableStack) {
	const { path } = disposables.use(await TemporaryDirectory.create(source.root));
	const { harnesses } = await inspect(source, path, []);
	return harnesses;
}

const NOTHING: KeptSessions = new Map<string, ReadonlySet<string>>();

async function sessionCuts(
	root: string,
	harnesses: ReadonlyMap<string, Inspected>,
	scope: SessionScope,
) {
	const listed = await listedHarnesses(root);
	const cuts: Cut[] = [];
	for (const id of new Set([...harnesses.keys(), ...listed])) {
		const own = harnesses.get(id);
		// A harness that the configuration no longer lists keeps nothing.
		// oxlint-disable-next-line no-await-in-loop -- one harness at a time bounds the open files
		const kept = typeof own === 'undefined' ? NOTHING : await keptSessions(own, scope);
		// oxlint-disable-next-line no-await-in-loop -- one harness at a time bounds the open files
		const chains = await chainCuts(own ?? openStore(root, id), kept);
		cuts.push(...chains);
	}
	return cuts;
}

type OpenStore = Pick<Inspected, 'store' | 'stored'>;

async function chainCuts({ store, stored }: OpenStore, kept: KeptSessions) {
	const cuts: Cut[] = [];
	await forEachInPool(await store.listChains(), async ({ key, directory }) => {
		const keep = kept.get(key);
		if (typeof keep === 'undefined') {
			cuts.push({
				paths: [directory],
				sessions: await store.count(key),
				apply: async () => await store.delete([directory]),
			});
			return;
		}

		const chain = await stored.get(key);
		const ids = chain.sessions
			.values()
			.filter(({ id }) => !keep.has(id))
			.map(({ id }) => id)
			.toArray();
		ids.push(...chain.broken);
		if (ids.length === 0) return;

		cuts.push({
			paths: ids.map(id => join(directory, id)),
			sessions: ids.length,
			async apply() {
				await store.prune(key, chain, ({ id }) => keep.has(id));
			},
		});
	});
	return cuts;
}

async function sizeOf(path: string) {
	const { isFile, size: own } = await statOf(path);
	if (isFile) return own;

	const files = await listFiles(path);
	const sizes: number[] = [];
	await forEachInPool(files, async file => {
		const { size } = await stat(file);
		sizes.push(size);
	});
	return fsum(sizes);
}

async function statOf(path: string) {
	const found = await stat(path);
	return { isFile: found.isFile(), size: found.size };
}

/** Resolve the inputs of a Run without starting a Harness. */
async function inspect(source: SuiteSource, directory: string, globs: readonly string[]) {
	const {
		config,
		cases: discovered,
		modules,
		plugins,
		servers,
	} = await prepareSuite(source, directory);
	const cases = selectCases(discovered, globs);
	const starts = await digestStarts(modules, cases);
	const checks = codeDigests(graderSources(modules));

	const harnesses = new Map(
		config.harness.values().map(harness => {
			const { id } = harness;
			const own = harnessCopies(plugins, id);
			const { run, judge } = resolveSettings(harness, {
				concurrency: config.concurrency,
				votes: config.judge.votes,
			});
			return [
				id,
				{
					agentSettings: new AgentSettings(run),
					plugins: own,
					digests: observationDigests(own.values(), servers),
					starts,
					version: once(harness.version),
					...openStore(source.root, id),
					codeDigests: checks,
					judgeDigests: judgeDigests(judge),
					conversations: planConversations(
						cases.filter(({ harness }) => harness.has(id)),
					),
				} satisfies Inspected,
			] as const;
		}),
	);
	return { cases, harnesses };
}

function openStore(root: string, harness: string) {
	const store = new Store(root, harness);
	return { store, stored: new Memo(async key => await store.load(key)) } satisfies OpenStore;
}

/** Every harness with a session or a part of one. `+config.ts` can have dropped it. */
async function listedHarnesses(root: string) {
	const found = new Set<string>();
	const parents = [cacheDirectory(root), evidenceDirectory(root), resumeDirectory(root)];
	const lists = await Promise.all(
		parents.map(
			async parent =>
				await ifExists(async () => await readdir(parent, { withFileTypes: true })),
		),
	);
	for (const list of lists) {
		if (typeof list === 'undefined') continue;
		for (const entry of list) if (entry.isDirectory()) found.add(entry.name);
	}
	return found;
}
