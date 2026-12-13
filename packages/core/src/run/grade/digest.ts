import { readdir } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { digestWithImports, type ModuleGraph } from '#run/digest/index.ts';
import { graderKindOf } from '#run/discover/index.ts';
import { ifExists } from '#run/files.ts';

/**
 * The digest of the `.ts` grader at `file`: the grader, its imports, and every file of `+graders/`
 * that is no grader. An edit of another grader or of a rubric thus keeps its stored scores.
 */
export async function digestGrader(modules: ModuleGraph, file: string) {
	const directory = dirname(file);
	const own = basename(file);

	// The Grader may have moved since discovery loaded it.
	const names = await ifExists(async () => await readdir(directory));
	const paths = names?.filter(name => graderKindOf(name) === 'none') ?? [];
	paths.push(own);

	return await digestWithImports(modules, directory, paths);
}
