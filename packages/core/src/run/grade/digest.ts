import { readdir } from 'node:fs/promises';
import { basename, dirname } from 'node:path';

import { digestWithImports, type ModuleGraph } from '#run/digest/index.ts';
import { graderKindOf } from '#run/discover/index.ts';

/**
 * The digest of the `.ts` grader at `file`: the grader, its imports, and every file of `+graders/`
 * that is no grader. An edit of another grader or of a rubric thus keeps its stored scores.
 */
export async function digestGrader(modules: ModuleGraph, file: string) {
	const directory = dirname(file);
	const own = basename(file);
	const names = await readdir(directory);
	return await digestWithImports(
		modules,
		directory,
		names.filter(name => name === own || graderKindOf(name) === 'none'),
	);
}
