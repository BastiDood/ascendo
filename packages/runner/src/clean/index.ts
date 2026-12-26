import { readdir, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import { settleAll } from '@ascendo/adapter/settle';
import { fsum } from 'd3-array';

import {
	cacheDirectory,
	evidenceDirectory,
	KEPT_LOCAL,
	localDirectory,
	resumeDirectory,
} from '#artifacts.ts';
import { ifExists, listFiles, removeTree } from '#files/index.ts';
import { forEachInPool } from '#pool/index.ts';
import { Store } from '#store/index.ts';
import { prepareSuite, type PreparedHarness, type SuiteSource } from '#suite/index.ts';
import { TemporaryDirectory } from '#temporary.ts';

import { keptSessions, type ChainReader, type KeptSessions, type SessionScope } from './kept.ts';
import type { CleanOptions, CleanResult, Measured } from './scopes.ts';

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
	const harnesses = await openHarnesses(source, temporary);
	return {
		logs: await measureCuts(await logCuts(root)),
		unused: await measureCuts(await sessionCuts(root, harnesses, 'unused')),
		superseded: await measureCuts(await sessionCuts(root, harnesses, 'superseded')),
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
			const harnesses = await openHarnesses(options, disposables);
			return await sessionCuts(options.root, harnesses, options.kind);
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

/** The sessions of one harness. */
interface OpenStore {
	readonly store: Store;
	readonly stored: ChainReader;
}

/** A harness of `+config.ts` with the conversations that `asc run full` would open. */
interface OpenHarness extends OpenStore, Pick<PreparedHarness, 'conversations'> {}

/** It reads the inputs of a Run without starting a Harness. */
async function openHarnesses(source: SuiteSource, disposables: AsyncDisposableStack) {
	const { root } = source;
	const { path } = disposables.use(await TemporaryDirectory.create(root));
	const { harnesses } = await prepareSuite(source, [], path);
	return new Map(
		harnesses.map(({ harness: { id }, conversations }) => [
			id,
			{ conversations, ...openStore(root, id) } satisfies OpenHarness,
		]),
	);
}

async function sessionCuts(
	root: string,
	harnesses: ReadonlyMap<string, OpenHarness>,
	scope: SessionScope,
) {
	const listed = await listedHarnesses(root);
	const cuts: Cut[] = [];
	for (const id of new Set([...harnesses.keys(), ...listed])) {
		// A harness that the configuration no longer lists keeps nothing.
		const own = harnesses.get(id) ?? { conversations: [], ...openStore(root, id) };
		// oxlint-disable-next-line no-await-in-loop -- one harness at a time bounds the open files
		const kept = await keptSessions(own.conversations, own.stored, scope);
		// oxlint-disable-next-line no-await-in-loop -- one harness at a time bounds the open files
		const chains = await chainCuts(own, kept);
		cuts.push(...chains);
	}
	return cuts;
}

function openStore(root: string, harness: string) {
	const store = new Store(root, harness);
	const stored = new Memo(async (key: string) => await store.readChain(key));
	return { store, stored } satisfies OpenStore;
}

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
