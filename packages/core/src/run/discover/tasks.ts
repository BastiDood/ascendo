import { posix } from 'node:path';

import type { Writable } from 'type-fest';

import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';
import { isModule, isPublic } from '#suite/names.ts';

import { groupEntries, type EntryFile } from './layout.ts';

export interface GraderFile {
	readonly id: string;
	readonly file: string;
}

export interface TaskFiles {
	readonly id: string;
	readonly prompt: string;
	readonly world?: string;
	readonly workspace?: string;
	readonly graders: readonly GraderFile[];
	readonly judges: readonly GraderFile[];
}

export class MissingPromptError extends AscendoError {
	override readonly name = 'MissingPromptError';
	readonly task: string;

	constructor(task: string) {
		super(`Task ${task} has no +prompt.md.`);
		this.task = task;
	}
}

export function groupTaskFiles(paths: readonly string[]) {
	return groupEntries(paths).map(([id, files]) => toTask(id, files));
}

function toTask(id: string, files: readonly EntryFile[]) {
	const prompt = files.find(({ role }) => role === '+prompt.md');
	if (typeof prompt === 'undefined') throw new MissingPromptError(id);

	const graders: GraderFile[] = [];
	const judges: GraderFile[] = [];
	const task: Writable<TaskFiles> = { id, prompt: prompt.path, graders, judges };
	for (const { role, name, path } of files) {
		switch (role) {
			case '+world.ts':
				task.world = path;
				break;
			case '+workspace':
				task.workspace = path;
				break;
			case '+graders':
				if (typeof name !== 'undefined') addGrader(graders, judges, name, path);
				break;
			default:
				break;
		}
	}

	graders.sort(({ id: a }, { id: b }) => compareCodeUnits(a, b));
	judges.sort(({ id: a }, { id: b }) => compareCodeUnits(a, b));
	return task;
}

function addGrader(graders: GraderFile[], judges: GraderFile[], name: string, file: string) {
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
