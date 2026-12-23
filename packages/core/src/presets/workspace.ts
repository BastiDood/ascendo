import type { GradeContext, WorkspaceChange } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

import { and, not, assertion, countResult, occurrence, pass, fail } from './assertion.ts';
import { parsePredicate, requireCondition, type Predicate, type Times } from './match.ts';
import { TextSelection, satisfies, type Expectation } from './text.ts';

/** Changes compare the boundaries of this Session only. */
export function file(path: string) {
	workspacePath(path);
	const start = at(path, 'start');
	const changed = change(path);

	return {
		initial: at(path, 'initial'),
		start,
		end: at(path, 'end'),
		created: change(path, 'created'),
		modified: change(path, 'modified'),
		deleted: change(path, 'deleted'),
		changed,
		preserved: and(start.exists, not(changed)),
	} as const;
}

function change(path: string, status?: WorkspaceChange['status']) {
	return assertion(({ workspace }) => {
		const changeAtPath = workspace.changes.find(item => item.path === path);
		const actual = changeAtPath?.status;
		return {
			value:
				typeof actual !== 'undefined' &&
				(typeof status === 'undefined' || actual === status),
			rationale: `\`${path}\` was ${actual ?? 'unchanged'}. Expected ${status ?? 'a change'}.`,
		};
	});
}

/** Exact POSIX names only. Never normalize a path into another selection. */
export function workspacePath(path: string) {
	if (
		typeof path !== 'string' ||
		path.includes('\\') ||
		path.includes('\0') ||
		path.includes(':') ||
		path.split('/').some(part => {
			switch (part) {
				case '':
				case '.':
				case '..':
					return true;
				default:
					return false;
			}
		})
	) {
		throw new AscendoError(`Expected a relative Workspace file path. Received \`${path}\`.`);
	}

	return path;
}

function at(path: string, point: 'initial' | 'start' | 'end') {
	const label = `The ${point} file \`${path}\``;
	const exists = assertion(async ({ workspace }) =>
		(await workspace[point].exists(path))
			? pass(`${label} exists.`)
			: fail(`${label} is absent.`),
	);

	return new TextSelection(
		label,
		exists,
		async ({ workspace }) => await workspace[point].readText(path),
	);
}

class Paths {
	readonly #label: string;
	readonly #filters: readonly Predicate<string>[];
	readonly #status: WorkspaceChange['status'] | undefined;

	constructor(filters: readonly Predicate<string>[], status?: WorkspaceChange['status']) {
		this.#label = `Files ${status ?? 'changed'}`;
		this.#filters = filters;
		this.#status = status;
	}

	where(predicate: Predicate<string>) {
		return new Paths([...this.#filters, parsePredicate(predicate)], this.#status);
	}

	times(times: Times) {
		const count = occurrence((context, bounds) => {
			const total = this.#selected(context).reduce(n => n + 1, 0);
			return countResult(this.#label, total, total, bounds);
		});
		return count.times(times);
	}

	satisfies(expected: Expectation<readonly string[]>) {
		requireCondition(expected);
		return assertion(
			async context =>
				await satisfies(this.#label, this.#selected(context).toArray(), expected),
		);
	}

	*#selected({ workspace }: GradeContext) {
		for (const { path, status } of workspace.changes) {
			if (typeof this.#status !== 'undefined' && this.#status !== status) continue;
			if (this.#filters.every(filter => filter(path))) yield path;
		}
	}
}

export const FILES = {
	changed: new Paths([]),
	created: new Paths([], 'created'),
	modified: new Paths([], 'modified'),
	deleted: new Paths([], 'deleted'),
} as const;
