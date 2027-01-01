import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import type { EvidenceSource } from '@ascendo/core';
import { ascending } from 'd3-array';

import { digestValue } from '#digest.ts';
import { ifExists } from '#files/index.ts';
import {
	digestWithImports,
	SourceFiles,
	type ModuleGraph,
	type SourceDigest,
} from '#sources/index.ts';
import type { Case, NamedGrader } from '#suite/discover/index.ts';

const CHECK_VERSION = 2;
/** A change of what the trace or the Transcript tells a Grader invalidates its scores. */
export const NORMALIZATION_VERSION = 6;

export type CodeDigests = ReturnType<typeof codeDigests>;

/** What each Code Grader of a Case can read decides the files that its digest covers. */
export function codeDigests(source: GraderSources) {
	return new Memo(
		(evalCase: Case) =>
			new Memo(async (named: NamedGrader) => {
				const { digest: files, external } = await source(evalCase, named);
				const evidence = checkEvidence(named);
				const digest = digestValue({ check: CHECK_VERSION, files, evidence });
				return { digest, external } satisfies SourceDigest;
			}),
	);
}

/** The Trace is derived from stored Evidence and knows nothing about the current Tool catalog. */
function checkEvidence({
	id,
	grader: {
		check: { sources },
	},
}: NamedGrader) {
	const normalization = sources.some(({ kind }) => kind === 'trace')
		? NORMALIZATION_VERSION
		: null;
	return {
		id,
		sources: sources.length < 2 ? sources : sources.toSorted(compareSources),
		normalization,
	};
}

/** Evidence membership is unordered. The check still evaluates its children in declaration order. */
function compareSources(left: EvidenceSource, right: EvidenceSource) {
	return left.kind === 'database' && right.kind === 'database'
		? ascending(left.server, right.server)
		: ascending(left.kind, right.kind);
}

type GraderSources = (evalCase: Case, named: NamedGrader) => Promise<SourceDigest>;

/**
 * A cached check covers its own source, its imports, and the shared files. An uncached one can read
 * any file in `+graders/` including Judge front matter.
 */
export function graderSources(modules: ModuleGraph) {
	const files = new SourceFiles();
	const inventories = new Memo(async ({ directory, graders, judges }: Case) => {
		const root = join(directory, '+graders');
		const ids = new Set<string>();
		for (const { id } of graders) ids.add(id);

		for (const { id } of judges) ids.add(id);

		// Discovery can have loaded a Grader that has since moved.
		const names = await ifExists(async () => await readdir(root));
		const shared = names?.filter(name => !ids.has(name)) ?? [];
		return { root, ids, shared };
	});

	const directories = new Memo(async (evalCase: Case) => {
		const { root, ids, shared } = await inventories.get(evalCase);
		return await digestWithImports(modules, files, root, [...shared, ...ids]);
	});

	return async (evalCase: Case, { id, grader }: NamedGrader) => {
		if (!grader.cache) return await directories.get(evalCase);

		const { root, shared } = await inventories.get(evalCase);
		return await digestWithImports(modules, files, root, [...shared, id]);
	};
}
