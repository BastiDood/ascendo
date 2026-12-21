import { posix } from 'node:path';

import { compareCodeUnits } from '@ascendo/adapter/order';
import { AscendoError } from '@ascendo/core';
import type { Writable } from 'type-fest';

import { isModule, isPublic } from '#suite/names.ts';

export interface EntryFile {
	readonly path: string;
	/** The segment below the directory of the entry, such as `+prompt.md` or `+graders`. */
	readonly role: string;
	/** The rest of the path below the role, such as the file name of a grader. */
	readonly name?: string;
}

export interface GroupedFile extends EntryFile {
	readonly id: string;
}

/**
 * Groups POSIX paths relative to the suite by the entry that `entryOf` reads from each path. A path
 * that `entryOf` reads no entry from belongs to no entry. An ID with a private segment is private.
 */
export function groupEntries(
	paths: readonly string[],
	entryOf: (path: string) => GroupedFile | undefined,
) {
	const files = paths
		.values()
		.map(path => entryOf(path))
		.filter(file => typeof file !== 'undefined');
	return Map.groupBy(files, ({ id }) => id)
		.entries()
		.filter(([id]) => id.split('/').every(segment => isPublic(segment)))
		.toArray()
		.sort(([a], [b]) => compareCodeUnits(a, b));
}

export interface GraderFile {
	/** The name of the file, so that a grader and a judge of one stem differ. */
	readonly id: string;
	readonly file: string;
}

export interface PromptFiles {
	readonly id: string;
	readonly prompt: string;
	readonly world?: string;
	readonly workspace?: string;
	readonly graders: readonly GraderFile[];
	readonly judges: readonly GraderFile[];
}

export class MissingPromptError extends AscendoError {
	override readonly name = 'MissingPromptError';
	readonly case: string;

	constructor(subject: string, kind: 'Case' | 'Turn' = 'Case') {
		super(`${kind} \`${subject}\` has no \`+prompt.md\`.`);
		this.case = subject;
	}
}

export function promptFiles(subjectId: string, files: readonly EntryFile[], conversation?: string) {
	const prompt = files.find(({ role }) => role === '+prompt.md');
	if (typeof prompt === 'undefined') {
		throw typeof conversation === 'string'
			? new MissingPromptError(`${conversation}/${subjectId}`, 'Turn')
			: new MissingPromptError(subjectId);
	}

	const graders: GraderFile[] = [];
	const judges: GraderFile[] = [];
	const subject: Writable<PromptFiles> = { id: subjectId, prompt: prompt.path, graders, judges };
	for (const { role, name, path } of files) {
		switch (role) {
			case '+world.ts':
				subject.world = path;
				break;
			case '+workspace':
				subject.workspace = path;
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
	return subject;
}

function addGrader(graders: GraderFile[], judges: GraderFile[], id: string, file: string) {
	switch (graderKindOf(id)) {
		case 'check':
			graders.push({ id, file });
			break;
		case 'judge':
			judges.push({ id, file });
			break;
		case 'none':
			break;
	}
}

/** What a file directly in `+graders/` is. */
function graderKindOf(name: string) {
	const extension = posix.extname(name);
	const stem = posix.basename(name, extension);
	switch (extension) {
		case '.ts':
			return isModule(stem) ? 'check' : 'none';
		case '.md':
			return isPublic(stem) ? 'judge' : 'none';
		default:
			return 'none';
	}
}
