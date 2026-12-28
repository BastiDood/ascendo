import type { GradeContext, WorkspaceChange } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

import { and, not, assertionFrom, countResult, pass, fail } from './assertion.ts';
import {
	parsePredicate,
	parseTimes,
	requireCondition,
	type Predicate,
	type Times,
} from './match.ts';
import { TextSelection, satisfies, type Expectation } from './text.ts';

class InvalidWorkspacePathError extends AscendoError {
	override readonly name = 'InvalidWorkspacePathError';
	readonly path: string;
	constructor(path: string) {
		super(`Expected a relative Workspace file path. Received \`${path}\`.`);
		this.path = path;
	}
}

const CHANGES = [{ kind: 'changes' }] as const;
const NO_FILTERS: readonly Predicate<string>[] = [];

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
	return assertionFrom(({ workspace }) => {
		const changeAtPath = workspace.changes.find(item => item.path === path);
		const actual = changeAtPath?.status;
		return {
			value:
				typeof actual !== 'undefined' &&
				(typeof status === 'undefined' || actual === status),
			rationale: `\`${path}\` was ${actual ?? 'unchanged'}. Expected ${status ?? 'a change'}.`,
		};
	}, CHANGES);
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
		throw new InvalidWorkspacePathError(path);
	}

	return path;
}

function at(path: string, point: 'initial' | 'start' | 'end') {
	const label = `The ${point} file \`${path}\``;
	const exists = assertionFrom(
		async ({ workspace }) => {
			const present = await workspace[point].exists(path);
			return present ? pass(`${label} exists.`) : fail(`${label} is absent.`);
		},
		[{ kind: point }],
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

	constructor(status: WorkspaceChange['status'] | undefined, filters = NO_FILTERS) {
		this.#label = `Files ${status ?? 'changed'}`;
		this.#filters = filters;
		this.#status = status;
	}

	where(predicate: Predicate<string>) {
		return new Paths(this.#status, [...this.#filters, parsePredicate(predicate)]);
	}

	times(times: Times) {
		const bounds = parseTimes(times);
		return assertionFrom(context => {
			const total = this.#selected(context).reduce(n => n + 1, 0);
			return countResult(this.#label, total, total, bounds);
		}, CHANGES);
	}

	satisfies(expected: Expectation<readonly string[]>) {
		requireCondition(expected);
		return assertionFrom(
			async context =>
				await satisfies(this.#label, this.#selected(context).toArray(), expected),
			CHANGES,
		);
	}

	*#selected({ workspace }: Pick<GradeContext, 'workspace'>) {
		for (const { path, status } of workspace.changes) {
			if (typeof this.#status !== 'undefined' && this.#status !== status) continue;
			if (this.#filters.every(filter => filter(path))) yield path;
		}
	}
}

export const FILES = {
	changed: new Paths(void 0),
	created: new Paths('created'),
	modified: new Paths('modified'),
	deleted: new Paths('deleted'),
} as const;
