import { posix } from 'node:path';

import type { Writable } from 'type-fest';

import { AscendoError } from '#errors.ts';
import { compareCodeUnits } from '#order.ts';
import { isModule, isPublic } from '#suite/names.ts';

import { groupEntries, type EntryFile, type GroupedFile } from './layout.ts';

export interface GraderFile {
	/** The name of the file, so that a grader and a judge of one stem differ. */
	readonly id: string;
	readonly file: string;
}

export interface CaseFiles {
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

	constructor(evalCase: string) {
		super(`Case ${evalCase} has no +prompt.md.`);
		this.case = evalCase;
	}
}

/** A directory is a case or a group of cases, never both. */
export class NestedCaseError extends AscendoError {
	override readonly name = 'NestedCaseError';
	readonly case: string;
	readonly outer: string;

	constructor(evalCase: string, outer: string) {
		super(`Case ${evalCase} is inside case ${outer}. A case cannot contain another case.`);
		this.case = evalCase;
		this.outer = outer;
	}
}

export function groupCaseFiles(paths: readonly string[]) {
	const cases = groupEntries(paths, caseFileOf).map(([id, files]) => toCase(id, files));

	for (const { id } of cases) {
		const outer = cases.find(({ id: other }) => id.startsWith(`${other}/`));
		if (typeof outer !== 'undefined') throw new NestedCaseError(id, outer.id);
	}

	return cases;
}

/**
 * The ID of a case is its path below `+cases/` up to the first `+` name. That name is the role. At
 * most one name follows it, such as the file name of a grader.
 */
function caseFileOf(path: string) {
	const [root, ...segments] = path.split('/');
	const at = segments.findIndex(segment => segment.startsWith('+'));
	if (root !== '+cases' || at < 1) return;

	const [role, ...names] = segments.slice(at);
	if (typeof role === 'undefined' || names.length > 1) return;

	const file: Writable<GroupedFile> = { id: segments.slice(0, at).join('/'), path, role };
	const [name] = names;
	if (typeof name !== 'undefined') file.name = name;
	return file;
}

function toCase(id: string, files: readonly EntryFile[]) {
	const prompt = files.find(({ role }) => role === '+prompt.md');
	if (typeof prompt === 'undefined') throw new MissingPromptError(id);

	const graders: GraderFile[] = [];
	const judges: GraderFile[] = [];
	const evalCase: Writable<CaseFiles> = { id, prompt: prompt.path, graders, judges };
	for (const { role, name, path } of files) {
		switch (role) {
			case '+world.ts':
				evalCase.world = path;
				break;
			case '+workspace':
				evalCase.workspace = path;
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
	return evalCase;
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
export function graderKindOf(name: string) {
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
