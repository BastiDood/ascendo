import { AscendoError } from '@ascendo/core';
import type { Writable } from 'type-fest';

import type { SessionSelection, WorldExport } from '#suite/discover/parse/index.ts';

import type { GraderSet, Judge, NamedGrader } from './case.ts';
import type { ContinuedStart } from './links.ts';

/** A Case with `after` starts from the state that the Case before it left. */
export class CaseStartStateError extends AscendoError {
	override readonly name = 'CaseStartStateError';
	readonly case: string;

	constructor(evalCase: string) {
		super(
			`Case \`${evalCase}\` has \`after\`. It cannot have a \`+world.ts\` or a \`+workspace/\`.`,
		);
		this.case = evalCase;
	}
}

/** Without a Grader, both Conditions would score 0. The Case would then look unchanged. */
export class MissingGraderError extends AscendoError {
	override readonly name = 'MissingGraderError';
	readonly case: string;

	constructor(evalCase: string) {
		super(`Case \`${evalCase}\` has no Grader. Add one to its \`+graders/\`.`);
		this.case = evalCase;
	}
}

/** What a root Case starts its conversation from. */
export interface RootState {
	readonly after?: never;
	readonly session: SessionSelection;
	readonly world: WorldExport;
	readonly workspace?: string;
}

export type CaseStart = ContinuedStart | RootState;

interface StartFiles {
	readonly world?: WorldExport | undefined;
	readonly workspace?: string | undefined;
}

/** Only a root Case has a start state. */
export function startOf(
	evalCase: string,
	prompt: ContinuedStart | Pick<RootState, 'after' | 'session'>,
	{ world, workspace }: StartFiles,
): CaseStart {
	if (typeof prompt.after !== 'undefined') {
		if (typeof world !== 'undefined' || typeof workspace !== 'undefined') {
			throw new CaseStartStateError(evalCase);
		}
		return { after: prompt.after };
	}

	const root: Writable<RootState> = {
		session: prompt.session,
		world: world ?? new Map<string, never>(),
	};
	if (typeof workspace !== 'undefined') root.workspace = workspace;
	return root;
}

interface LoadedGraders {
	readonly graders: readonly NamedGrader[];
	readonly judges: readonly Judge[];
}

export function graderSetOf(
	evalCase: string,
	{ graders: [grader, ...graders], judges }: LoadedGraders,
): GraderSet {
	if (typeof grader !== 'undefined') return { graders: [grader, ...graders], judges };

	const [judge, ...others] = judges;
	if (typeof judge === 'undefined') throw new MissingGraderError(evalCase);
	return { graders: [], judges: [judge, ...others] };
}
