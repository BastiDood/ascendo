import { ancestorsOf } from '@ascendo/adapter/paths';
import { AscendoError } from '@ascendo/core';
import type { Writable } from 'type-fest';

import {
	groupEntries,
	promptFiles,
	type PromptFiles,
	type EntryFile,
	type GroupedFile,
} from './layout.ts';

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
	const cases: PromptFiles[] = [];
	const groups = new Map<string, string>();
	for (const [id, files] of groupEntries(paths, caseTreeFileOf)) {
		const entries: EntryFile[] = [];
		for (const file of files) {
			if (file.role === '+config.ts' && typeof file.name === 'undefined') {
				groups.set(id, file.path);
			} else {
				entries.push(file);
			}
		}

		if (entries.length > 0) cases.push(promptFiles(id, entries));
	}

	const ids = new Set(cases.map(({ id }) => id));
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

/**
 * The ID of a case is its path below `+cases/` up to the first `+` name. That name is the role. At
 * most one name follows it, such as the file name of a grader.
 */
function caseTreeFileOf(path: string) {
	const [root, ...segments] = path.split('/');
	const at = segments.findIndex(segment => segment.startsWith('+'));
	if (root !== '+cases' || at < 1) return;

	const [role, ...names] = segments.slice(at);
	if (typeof role === 'undefined' || names.length > 1) return;

	const [name] = names;
	// Only a direct Group configuration or a path from the Case file patterns belongs here.
	if (name === '+config.ts' && role !== '+graders') return;

	const file: Writable<GroupedFile> = { id: segments.slice(0, at).join('/'), path, role };
	if (typeof name !== 'undefined') file.name = name;
	return file;
}
