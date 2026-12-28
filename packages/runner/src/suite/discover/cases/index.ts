import { posix } from 'node:path';

import { ancestorsOf } from '@ascendo/adapter/paths';
import { AscendoError } from '@ascendo/core';
import { ascending } from 'd3-array';
import type { Writable } from 'type-fest';

import { isModule, isPublic } from '#inventory/names.ts';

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
		super(`Case \`${evalCase}\` has no \`+prompt.md\`.`);
		this.case = evalCase;
	}
}

/** A directory is a case or a group of cases, never both. */
export class NestedCaseError extends AscendoError {
	override readonly name = 'NestedCaseError';
	readonly case: string;
	readonly outer: string;

	constructor(evalCase: string, outer: string) {
		super(
			`Case \`${evalCase}\` is inside case \`${outer}\`. A case cannot contain another case.`,
		);
		this.case = evalCase;
		this.outer = outer;
	}
}

/** A Group configuration belongs only in a Group directory. */
export class GroupConfigPlacementError extends AscendoError {
	override readonly name = 'GroupConfigPlacementError';
	readonly file: string;
	readonly case: string;

	constructor(file: string, evalCase: string) {
		super(
			`\`${file}\` belongs to Case \`${evalCase}\`. Only a Group can have this configuration.`,
		);
		this.file = file;
		this.case = evalCase;
	}
}

export class EmptyGroupError extends AscendoError {
	override readonly name = 'EmptyGroupError';
	readonly file: string;

	constructor(file: string) {
		super(`\`${file}\` configures a Group with no public descendant Case.`);
		this.file = file;
	}
}

export function groupCaseFiles(paths: readonly string[]) {
	const cases: CaseFiles[] = [];
	const groups = new Map<string, string>();
	const files = Iterator.from(paths)
		.map(path => caseTreeFileOf(path))
		.filter(file => typeof file !== 'undefined');
	// An ID with a private segment is private.
	const entries = Map.groupBy(files, ({ id }) => id)
		.entries()
		.filter(([id]) => id.split('/').every(segment => isPublic(segment)))
		.toArray()
		.sort(([a], [b]) => ascending(a, b));
	for (const [id, files] of entries) {
		const own: CaseTreeFile[] = [];
		for (const file of files) {
			if (file.role === '+config.ts' && typeof file.name === 'undefined') {
				groups.set(id, file.path);
			} else {
				own.push(file);
			}
		}

		if (own.length > 0) cases.push(caseFilesOf(id, own));
	}

	const ids = new Set(cases.values().map(({ id }) => id));
	const groupsWithCases = new Set<string>();
	for (const { id } of cases) {
		let outer: string | undefined;
		for (const parent of ancestorsOf(id)) {
			if (ids.has(parent)) outer = parent;
			if (groups.has(parent)) groupsWithCases.add(parent);
		}

		if (typeof outer !== 'undefined') throw new NestedCaseError(id, outer);
	}

	for (const [id, file] of groups) {
		const outer = ids.has(id) ? id : ancestorsOf(id).find(parent => ids.has(parent));
		if (typeof outer !== 'undefined') throw new GroupConfigPlacementError(file, outer);
		if (!groupsWithCases.has(id)) throw new EmptyGroupError(file);
	}

	return { cases, groups };
}

interface CaseTreeFile {
	readonly id: string;
	readonly path: string;
	/** The segment below the directory of the case, such as `+prompt.md` or `+graders`. */
	readonly role: string;
	/** The rest of the path below the role, such as the file name of a grader. */
	readonly name?: string;
}

/**
 * The ID of a case is its path below `+cases/` up to the first `+` name. That name is the role. At
 * most one name follows it, such as the file name of a grader.
 */
function caseTreeFileOf(path: string) {
	const [root, ...segments] = path.split('/');
	const at = segments.findIndex(segment => segment.startsWith('+'));
	if (root !== '+cases' || at < 1) return;

	const [role, name, ...rest] = segments.slice(at);
	if (typeof role === 'undefined' || rest.length > 0) return;

	// Only a direct Group configuration or a path from the Case file patterns belongs here.
	if (name === '+config.ts' && role !== '+graders') return;

	const file: Writable<CaseTreeFile> = { id: segments.slice(0, at).join('/'), path, role };
	if (typeof name !== 'undefined') file.name = name;
	return file;
}

function caseFilesOf(id: string, files: readonly CaseTreeFile[]) {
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
				if (typeof name !== 'undefined') addGrader(name, path, graders, judges);
				break;
			default:
				break;
		}
	}

	graders.sort(compareIds);
	judges.sort(compareIds);
	return evalCase;
}

function compareIds({ id: a }: Pick<GraderFile, 'id'>, { id: b }: Pick<GraderFile, 'id'>) {
	return ascending(a, b);
}

function addGrader(id: string, file: string, graders: GraderFile[], judges: GraderFile[]) {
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
