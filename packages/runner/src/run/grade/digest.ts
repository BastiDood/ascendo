import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { Memo } from '@ascendo/adapter/memo';

import {
	digestValue,
	digestWithImports,
	SourceFiles,
	type ModuleGraph,
} from '#run/digest/index.ts';
import type { Case, Turn } from '#run/discover/index.ts';
import { ifExists } from '#run/files.ts';
import type { Server } from '#run/servers/index.ts';
import { NORMALIZATION_VERSION } from '#run/trace/index.ts';

export type CodeDigests = ReturnType<typeof codeDigests>;

/** The trace lists the Tools of every Fake Server even outside the Server Set. */
export function codeDigests(
	servers: ReadonlyMap<string, { readonly server: Server }>,
	source: GraderSources,
) {
	const trace = digestValue({
		normalization: NORMALIZATION_VERSION,
		check: 1,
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
					return digestValue({ trace, id, files });
				}),
		),
	};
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
