import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';
import type { JsonObject } from 'type-fest';

import {
	digestValue,
	digestWithImports,
	SourceFiles,
	type ModuleGraph,
} from '#run/digest/index.ts';
import type { Case, Turn } from '#run/discover/index.ts';
import { ifExists } from '#run/files.ts';
import type { Server } from '#run/servers/index.ts';
import { NORMALIZATION_VERSION } from '#run/trace.ts';

/** The trace lists the Tools of every Fake Server even outside the Server Set. */
export function codeDigests(
	servers: ReadonlyMap<string, { readonly server: Server }>,
	source: GraderSources,
) {
	const trace = digestValue({
		normalization: NORMALIZATION_VERSION,
		tools: servers
			.values()
			.map(({ server }) => [server.id, server.tools.map(({ name }) => name)] as const)
			.toArray(),
	});
	return {
		all: new Memo(async (evalCase: Case | Turn) => {
			const files = await source(evalCase);
			return digestValue({ trace, files });
		}),
		checks: new Memo(
			(evalCase: Case | Turn) =>
				new Memo(async (id: string) => {
					const files = await source(evalCase, id);
					return graderDigest({ trace, id, files });
				}),
		),
	};
}

export type CodeDigests = ReturnType<typeof codeDigests>;

/** The Pin uses the digest directly. A Judge also binds its Store key to the evidence of one Attempt. */
export function graderDigest(inputs: JsonObject) {
	const digest = digestValue(inputs);
	const keys = new Memo((session: string) => digestValue({ session, grader: digest }));
	return { digest, keys };
}

/**
 * Each cached check covers its own source, its imports, and the shared files.
 * The Pin can also need the entire directory. Both use one inventory per Case.
 */
export function graderSources(modules: ModuleGraph) {
	const files = new SourceFiles();
	const inventory = new Memo(async ({ directory, graders, judges }: Case | Turn) => {
		const root = join(directory, '+graders');
		const ids = new Set([...graders, ...judges].map(({ id }) => id));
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

type GraderSources = ReturnType<typeof graderSources>;
