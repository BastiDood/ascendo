import { posix } from 'node:path';

import { AscendoError } from '#errors.ts';
import { isModule, isPublic } from '#names.ts';
import { compareCodeUnits } from '#order.ts';

export interface GraderFile {
	readonly id: string;
	readonly file: string;
}

export interface TaskFiles {
	readonly id: string;
	readonly prompt: string;
	world?: string;
	workspace?: string;
	readonly graders: GraderFile[];
	readonly judges: GraderFile[];
}

export class MissingPromptError extends AscendoError {
	override readonly name = 'MissingPromptError';
	readonly task: string;

	constructor(task: string) {
		super(`Task ${task} has no +prompt.md.`);
		this.task = task;
	}
}

interface PartialTask extends Omit<TaskFiles, 'prompt'> {
	prompt?: string;
}

/** The paths must be POSIX and relative to the suite, because the task ID is the second segment. */
export function groupTaskFiles(paths: readonly string[]) {
	const groups = Map.groupBy(paths, path => {
		const [, id = ''] = path.split('/');
		return id;
	});

	const tasks = groups
		.entries()
		.filter(([id]) => isPublic(id))
		.map(([id, files]) => toTask(id, files))
		.toArray();

	return tasks.sort(({ id: a }, { id: b }) => compareCodeUnits(a, b));
}

function toTask(id: string, files: readonly string[]) {
	const task = files.reduce<PartialTask>(
		(task, file) => {
			const [role = '', name] = file.split('/').slice(2);
			switch (role) {
				case '+prompt.md':
					task.prompt = file;
					break;
				case '+world.ts':
					task.world = file;
					break;
				case '+workspace':
					task.workspace = file;
					break;
				case '+graders':
					if (typeof name !== 'undefined') addGrader(task, name, file);
					break;
				default:
					break;
			}
			return task;
		},
		{ id, graders: [], judges: [] },
	);

	const { prompt } = task;
	if (typeof prompt === 'undefined') throw new MissingPromptError(id);

	task.graders.sort(({ id: a }, { id: b }) => compareCodeUnits(a, b));
	task.judges.sort(({ id: a }, { id: b }) => compareCodeUnits(a, b));
	return { ...task, prompt };
}

function addGrader({ graders, judges }: PartialTask, name: string, file: string) {
	const extension = posix.extname(name);
	const id = posix.basename(name, extension);
	switch (extension) {
		case '.ts':
			if (isModule(id)) graders.push({ id, file });
			break;
		case '.md':
			if (isPublic(id)) judges.push({ id, file });
			break;
		default:
			break;
	}
}
