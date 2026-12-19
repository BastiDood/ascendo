import { readdir, rm, stat } from 'node:fs/promises';
import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import { fsum } from 'd3-array';

import {
	htmlDirectory,
	pinStagingDirectory,
	logsDirectory,
	reportsDirectory,
	storesDirectory,
} from '#artifacts.ts';
import { caseChainKey, minimumAttemptsOf } from '#run/attempt.ts';
import { CONDITIONS } from '#run/condition.ts';
import type { Case } from '#run/discover/index.ts';
import { ifExists } from '#run/files.ts';
import { numbersAmong, observationDigests } from '#run/generation.ts';
import { openRecording } from '#run/history/index.ts';
import type { Invocation } from '#run/invocation.ts';
import { startAfter, worldStart, type Start } from '#run/launch.ts';
import { planChains, planKey, type Chain } from '#run/plan/index.ts';
import { forEachInPool } from '#run/pool/index.ts';
import { harnessCopies, prepareSuite, type SuiteSource } from '#run/prepare.ts';
import { ROLES, type Role } from '#run/role.ts';
import { selectCases } from '#run/select.ts';
import { harnessesOf, resolveSettings } from '#run/settings.ts';
import { copyStarts } from '#run/starts.ts';
import { Store } from '#run/store.ts';
import { TemporaryDirectory } from '#run/temporary.ts';
import { turnChainKey } from '#run/turn.ts';

import { needsSession } from './pending.ts';
import {
	chosenGenerations,
	staleEntries,
	turnTreeOf,
	type StaleEntry,
	type TurnNode,
} from './prune.ts';

export interface ListOptions extends SuiteSource {
	readonly globs: readonly string[];
}

/** The exclusive checkout lock keeps every Generation stable throughout the listing. */
export async function listCases({ globs, ...source }: ListOptions) {
	await using temporary = await TemporaryDirectory.create('ascendo-');
	const { cases, configured, maxRuns } = await inspect(source, temporary.path, globs);
	const pending = new Set<string>();
	await Promise.all(
		configured.values().map(async ({ keying, cases: own }) => {
			const { chains, plans, completed } = await reachSuite(keying, own, {
				aggressive: true,
				maxRuns,
			});
			const counts = new Map<Role, number>();
			await Promise.all(
				plans.entries().map(async ([role, key]) => {
					const plan = await keying.store.readPlan(key);
					if (typeof plan !== 'undefined') counts.set(role, plan.runs);
				}),
			);
			for (const chain of chains) {
				if (needsSession(completed.get(chain), counts.get(chain.case.role))) {
					pending.add(chain.case.id);
				}
			}
		}),
	);
	return cases
		.values()
		.filter(({ id }) => pending.has(id))
		.map(({ id }) => id)
		.toArray();
}

export interface CleanResult {
	readonly sessions: number;
	readonly bytes: number;
	readonly directories: readonly string[];
}
export interface CleanOptions extends SuiteSource {
	/**
	 * Keeps only the generation of each chain in use that the next run reuses. Keeps only the plans
	 * of a full run of the whole suite on those generations.
	 */
	readonly aggressive: boolean;
}

/**
 * Deletes the reports and the raw logs below `.ascendo/local/`, the leftovers of the staging
 * directory of each store, and the evidence of the store that the current suite no longer uses.
 * A chain is in use when `asc run full` of the whole suite would compute its key from a kept
 * recording. Returns what it deleted: the attempts and the recordings with their size on disk, and
 * the directories below `.ascendo/local/`.
 */
export async function clean({ aggressive, ...source }: CleanOptions) {
	const { root } = source;
	await using temporary = await TemporaryDirectory.create('ascendo-');
	const { path: directory } = temporary;
	const { configured, maxRuns } = await inspect(source, directory, []);
	const ids = new Set(configured.keys());
	for (const id of await listedHarnesses(root)) ids.add(id);

	const stores = await Promise.all(
		ids.values().map(async id => {
			const harness = configured.get(id);
			if (typeof harness === 'undefined') {
				const store = new Store(root, id);
				const reached = { dropped: new Map<string, number[]>(), plans: new Set<string>() };
				return await staleOf(store, reached, await listStore(store));
			}

			const { keying, cases } = harness;
			const { store } = keying;
			const [reached, listed] = await Promise.all([
				reachSuite(keying, cases, { aggressive, maxRuns }),
				listStore(store),
			]);
			const { dropped, plans } = reached;
			return await staleOf(
				store,
				aggressive ? { dropped, plans: new Set(plans.values()) } : { dropped },
				listed,
			);
		}),
	);

	const sessions = fsum(stores, ({ measured }) => measured.sessions);
	const bytes = fsum(stores, ({ measured }) => measured.bytes);
	await settleAll(
		stores.values().map(async ({ store, entries }) => {
			await store.delete(entries);
		}),
	);
	const directories = [
		reportsDirectory(root),
		logsDirectory(root),
		pinStagingDirectory(root),
		htmlDirectory(root),
	];
	await settleAll(
		directories.values().map(async local => {
			await rm(local, { recursive: true, force: true });
		}),
	);
	const result: CleanResult = { sessions, bytes, directories };
	return result;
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
	const starts = await copyStarts(modules, cases, join(directory, '+workspaces'));

	const configured = new Map(
		harnessesOf(config)
			.values()
			.map(harness => {
				const { id } = harness;
				const store = new Store(source.root, id);
				const own = harnessCopies(plugins, id);
				const keying = {
					settings: resolveSettings(harness, {
						concurrency: config.concurrency,
						votes: config.judge.votes,
					}),
					servers,
					plugins: own,
					digests: observationDigests(own.values(), servers.values()),
					starts,
					store,
				} satisfies Keying;

				return [
					id,
					{ keying, cases: cases.filter(({ harness: set }) => set.has(id)) },
				] as const;
			}),
	);
	return { cases, configured, maxRuns: config.maxRuns };
}

/** The harnesses with a store, which can include a harness that `+config.ts` no longer lists. */
async function listedHarnesses(root: string) {
	const entries = await ifExists(
		async () => await readdir(storesDirectory(root), { withFileTypes: true }),
	);
	return typeof entries === 'undefined'
		? []
		: entries
				.values()
				.filter(entry => entry.isDirectory())
				.map(({ name }) => name);
}

/**
 * The entries of one store that `asc clean` deletes, and the sessions among them. It measures as
 * many stale entries at once as the machine runs in parallel. A store of many stale generations
 * thus never has the files of all of them in flight.
 */
async function staleOf(
	store: Store,
	{ dropped, plans }: Reached,
	{ chains, staging }: Awaited<ReturnType<typeof listStore>>,
) {
	const stale = [...staleEntries(chains, dropped)];
	const entries = [...stale.values().map(({ entry }) => entry), ...staging];
	if (typeof plans !== 'undefined') {
		for (const { key, file } of await store.listPlans()) {
			if (!plans.has(key)) entries.push(file);
		}
	}

	let sessions = 0;
	let bytes = 0;
	await forEachInPool(stale, async own => {
		const { sessions: count, bytes: size } = await measure(own);
		sessions += count;
		bytes += size;
	});
	return { store, entries, measured: { sessions, bytes } };
}

/**
 * The sessions of a stale entry and the size of its files from one listing of its tree. A session
 * is an attempt below a generation of sessions, or the recording of a generation of a turn. It
 * reads the size of as many files at once as the machine runs in parallel.
 */
async function measure({ kind, entry, whole }: StaleEntry) {
	const entries = await readdir(entry, { recursive: true, withFileTypes: true });
	let bytes = 0;
	await forEachInPool(
		entries.values().filter(own => own.isFile()),
		async ({ parentPath, name }) => {
			const { size } = await stat(join(parentPath, name));
			bytes += size;
		},
	);
	const generations = whole
		? new Set(
				numbersAmong(entries.values().filter(({ parentPath }) => parentPath === entry)).map(
					number => join(entry, number.toString()),
				),
			)
		: new Set([entry]);
	const sessions =
		kind === 'turns'
			? generations.size
			: numbersAmong(
					entries.values().filter(({ parentPath }) => generations.has(parentPath)),
				).reduce(count => count + 1, 0);
	return { sessions, bytes };
}

/** The chains and the leftovers of the staging directory of one store. */
async function listStore(store: Store) {
	const [chains, staging] = await Promise.all([store.listChains(), store.listStaging()]);
	return { chains, staging };
}

/**
 * Computes the key of every chain that `asc run full` of the whole suite would compute, with no
 * session. A chain that continues a turn has a key for each kept recording of the turn. By default,
 * these are the chains below every stored recording, which a revert can make the chosen one again.
 * With `--aggressive`, it reads the generations of the chains of the cases after the walk, as many
 * chains at once as the machine runs in parallel.
 */
async function reachSuite(
	keying: Keying,
	cases: readonly Case[],
	{ aggressive, maxRuns }: { readonly aggressive: boolean; readonly maxRuns: number },
) {
	const chains = planChains({ cases, conditions: CONDITIONS });
	const { starting, roots } = turnTreeOf(chains);
	const walk = {
		keying,
		aggressive,
		dropped: new Map<string, number[]>(),
		cases: new Array<ReachedCase>(),
	} satisfies Walk;
	for (const chain of starting) {
		reachCase(walk, chain, worldStart(keying.starts, chain.case, chain.case.world));
	}
	await Promise.all(
		roots.values().map(async node => {
			const { conversation, world } = node.job.turn;
			await reachTurn(walk, node, worldStart(keying.starts, conversation, world));
		}),
	);

	const { dropped } = walk;
	const completed = new Map<Chain<Case>, ReadonlySet<number>>();
	if (!aggressive) {
		for (const { key } of walk.cases) dropped.set(keying.store.sessionChain(key), []);
		return { chains, dropped, completed, plans: new Map<Role, string>() };
	}

	const marks = new Map<Chain<Case>, string | undefined>();
	await forEachInPool(walk.cases, async reached => {
		const { directory, generations, mark, attempts } = await chosenOf(keying, reached);
		dropped.set(directory, generations);
		marks.set(reached.chain, mark);
		if (typeof attempts !== 'undefined') {
			completed.set(
				reached.chain,
				new Set(
					attempts
						.values()
						.filter(({ completed }) => completed)
						.map(({ attempt }) => attempt),
				),
			);
		}
	});
	return { chains, dropped, completed, plans: planKeysOf(chains, marks, maxRuns) };
}

/** The chain of a turn, then the chains below each recording that it keeps. */
async function reachTurn(
	walk: Walk,
	{ job, turns, cases }: TurnNode<Case>,
	start: Pick<Start, 'digest' | 'world'>,
) {
	const { keying, aggressive, dropped } = walk;
	const { store, digests } = keying;
	const key = turnChainKey(keying, job, start);
	const stored = await store.turnGenerations(key);
	const own = aggressive ? chosenGenerations(stored, { minimum: 0, digests }) : stored;
	dropped.set(
		store.turnChain(key),
		stored.reduce<number[]>((numbers, generation) => {
			if (!own.includes(generation)) numbers.push(generation.number);
			return numbers;
		}, []),
	);

	const servers = job.turn.world.map(({ server: { id } }) => id);
	await Promise.all(
		own.values().map(async ({ number, meta }) => {
			const directory = store.turnDirectory({ chain: key, number });
			// A stale recording records again. What continues it then gets new keys.
			const recording = await openRecording(directory, servers, meta);
			if (typeof recording === 'undefined') return;

			const next = startAfter(job, recording);
			for (const chain of cases) reachCase(walk, chain, next);
			await Promise.all(
				turns.values().map(async child => {
					await reachTurn(walk, child, next);
				}),
			);
		}),
	);
}

/** Collects the key of the chain of a case. */
function reachCase(
	{ keying, cases }: Walk,
	chain: Chain<Case>,
	start: Pick<Start, 'digest' | 'world'>,
) {
	cases.push({ chain, key: caseChainKey(keying, chain, start) });
}

/**
 * The generations that a chain of a case drops with `--aggressive`, and the mark of the generation
 * that the next run reuses. Without a chosen generation, the next run starts the emptied chain at
 * generation 1 with a new mark. No stored plan then has its key.
 */
async function chosenOf({ store, digests }: Keying, { chain, key }: ReachedCase) {
	const stored = await store.sessionGenerations(key);
	const [chosen] = chosenGenerations(stored, {
		minimum: minimumAttemptsOf(chain.condition),
		digests,
	});
	const directory = store.sessionChain(key);
	const generations = stored.reduce<number[]>((numbers, { number }) => {
		if (number !== chosen?.number) numbers.push(number);
		return numbers;
	}, []);
	if (typeof chosen === 'undefined') return { directory, generations };

	const mark = await store.readMark({ chain: key, number: chosen.number });
	return { directory, generations, mark, attempts: chosen.attempts };
}

/** The plan key of each role whose every chain the walk reached. */
function planKeysOf(
	chains: readonly Chain<Case>[],
	marks: ReadonlyMap<Chain<Case>, string | undefined>,
	maxRuns: number,
) {
	const plans = new Map<Role, string>();
	for (const role of ROLES) {
		const own = chains.reduce<(string | undefined)[]>((found, chain) => {
			if (chain.case.role === role) found.push(marks.get(chain));
			return found;
		}, []);
		if (own.length > 0 && own.every(mark => typeof mark === 'string')) {
			plans.set(role, planKey(role, own, maxRuns));
		}
	}
	return plans;
}

/** What the keys of the chains of one harness depend on. */
type Keying = Pick<Invocation, 'settings' | 'servers' | 'plugins' | 'starts' | 'digests' | 'store'>;

/** What the current suite uses of the store of one harness. */
interface Reached {
	/** The generations that each chain directory in use drops. A chain that keeps all drops none. */
	readonly dropped: ReadonlyMap<string, readonly number[]>;
	/** The keys of the plans that it keeps. It keeps every plan without them. */
	readonly plans?: ReadonlySet<string>;
}

/** The chain of a case that the walk reached, with its key. */
interface ReachedCase {
	readonly chain: Chain<Case>;
	readonly key: string;
}

/** What a walk of the turn tree of one harness shares and fills. */
interface Walk {
	readonly keying: Keying;
	readonly aggressive: boolean;
	readonly dropped: Map<string, number[]>;
	readonly cases: ReachedCase[];
}
