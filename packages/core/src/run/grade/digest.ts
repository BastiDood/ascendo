import { readdir } from 'node:fs/promises';
import { join } from 'node:path';

import { digestWithImports, SourceFiles, type ModuleGraph } from '#run/digest/index.ts';
import type { Case } from '#run/discover/index.ts';
import { ifExists } from '#run/files.ts';
import type { Invocation } from '#run/invocation.ts';
import { Memo } from '#run/memo.ts';
import { NORMALIZATION_VERSION } from '#run/trace.ts';

/** The trace lists the Tools of every Fake Server even outside the Server Set. */
export function traceInputs(servers: Invocation['servers']) {
	return {
		normalization: NORMALIZATION_VERSION,
		tools: servers
			.values()
			.map(({ server }) => [server.id, server.tools.map(({ name }) => name)] as const)
			.toArray(),
	};
}

/**
 * Each cached check covers its own source, its imports, and the shared files.
 * The Pin can also need the entire directory. Both use one inventory per Case.
 */
export function graderDigests(modules: ModuleGraph) {
	const files = new SourceFiles();
	const inventory = new Memo(async ({ directory, graders, judges }: Case) => {
		const root = join(directory, '+graders');
		const ids = new Set([...graders, ...judges].map(({ id }) => id));
		// Discovery can have loaded a Grader that has since moved.
		const names = await ifExists(async () => await readdir(root));
		const shared = names?.filter(name => !ids.has(name)) ?? [];
		return { root, ids, shared };
	});

	return {
		graderDigests: new Memo(async (evalCase: Case) => {
			const { root, ids, shared } = await inventory.get(evalCase);
			return await digestWithImports(modules, root, [...ids, ...shared], files);
		}),
		checkDigests: new Memo(
			(evalCase: Case) =>
				new Memo(async (id: string) => {
					const { root, shared } = await inventory.get(evalCase);
					return await digestWithImports(modules, root, [...shared, id], files);
				}),
		),
	};
}
