import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import type { EvidenceSource } from '@ascendo/core';
import { ascending } from 'd3-array';

import {
	digestValue,
	digestWithImports,
	SourceFiles,
	type ModuleGraph,
} from '#run/digest/index.ts';
import type { Case, CodeCheck, Turn } from '#run/discover/index.ts';
import { ifExists } from '#run/files.ts';
import { NORMALIZATION_VERSION } from '#run/trace/index.ts';

const CHECK_VERSION = 1;

export type CodeDigests = ReturnType<typeof codeDigests>;

export function codeDigests(source: GraderSources) {
	return {
		all: new Memo(async (evalCase: Case | Turn) => {
			const files = await source(evalCase);
			return digestValue({
				check: CHECK_VERSION,
				files,
				evidence: evalCase.graders.map(checkEvidence),
			});
		}),
		checks: new Memo(
			(evalCase: Case | Turn) =>
				new Memo(async (grader: CodeCheck) => {
					const files = await source(evalCase, grader.id);
					return digestValue({
						check: CHECK_VERSION,
						files,
						evidence: checkEvidence(grader),
					});
				}),
		),
	};
}

/** The Trace is derived from stored Evidence and knows nothing about the current Tool catalog. */
function checkEvidence({
	id,
	grader: {
		check: { sources },
	},
}: CodeCheck) {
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

type GraderSources = ReturnType<typeof graderSources>;

/**
 * Each cached check covers its own source, its imports, and the shared files.
 * The Pin can also need the entire directory. Both use one inventory per Case.
 */
export function graderSources(modules: ModuleGraph) {
	const files = new SourceFiles();
	const inventory = new Memo(async ({ directory, graders, judges }: Case | Turn) => {
		const root = join(directory, '+graders');
		const ids = new Set<string>();
		for (const { id } of graders) ids.add(id);

		for (const { id } of judges) ids.add(id);

		// Discovery can have loaded a Grader that has since moved.
		const names = await ifExists(async () => await readdir(root));
		const shared = names?.filter(name => !ids.has(name)) ?? [];
		return { root, ids, shared };
	});

	return async (evalCase: Case | Turn, id?: string) => {
		const { root, ids, shared } = await inventory.get(evalCase);
		const paths = typeof id === 'undefined' ? [...ids, ...shared] : [...shared, id];
		return await digestWithImports(modules, root, paths, files);
	};
}
