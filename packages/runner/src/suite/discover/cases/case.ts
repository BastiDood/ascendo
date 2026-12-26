import type { Role } from '@ascendo/reporter';
import type { NonEmptyTuple, Writable } from 'type-fest';

import type { DigestedServer } from '#servers/index.ts';
import type { GraderExport, JudgeFrontMatter } from '#suite/discover/parse/index.ts';
import type { ServerStart } from '#suite/discover/worlds.ts';
import type { Overrides } from '#suite/settings.ts';

import type { DeclaredTriggers } from './triggers.ts';

export interface Judge {
	readonly id: string;
	readonly frontMatter: JudgeFrontMatter;
	readonly overrides: Overrides;
	readonly rubric: string;
}

export interface NamedGrader {
	readonly id: string;
	readonly grader: GraderExport;
}

interface CodeGraded {
	readonly graders: NonEmptyTuple<NamedGrader>;
	readonly judges: readonly Judge[];
}

interface Judged {
	readonly graders: readonly NamedGrader[];
	readonly judges: NonEmptyTuple<Judge>;
}

/** A Case has at least one Grader. The judges are in Grader ID order for the Case definition. */
export type GraderSet = CodeGraded | Judged;

/** Some or all Graders of a Case. */
export interface CaseGraders {
	readonly graders: readonly NamedGrader[];
	readonly judges: readonly Judge[];
}

/** Each Grader with the settings that its Case resolved. */
export function* gradersOf({ graders, judges }: CaseGraders) {
	for (const { id, grader } of graders) yield { id, settings: grader };

	for (const { id, frontMatter } of judges) yield { id, settings: frontMatter };
}

export interface CaseFields {
	readonly id: string;
	readonly directory: string;
	readonly prompt: string;
	readonly overrides: Overrides;
	readonly role: Role;
	/** The skills and agents of the plugins that every plugin run should fire. */
	readonly triggers: DeclaredTriggers;
	/**
	 * The world for each server that the sessions get. The servers keep suite order. A Case with
	 * `after` gets those of the root Case.
	 */
	readonly world: readonly ServerStart<DigestedServer>[];
	/** The plugins that the plugin condition loads, sorted. A Case with `after` loads those of the root Case. */
	readonly plugins: readonly string[];
	/** The IDs of the Harnesses that run this Case. */
	readonly harness: ReadonlySet<string>;
}

/** It starts its own conversation from its World and its Workspace. */
interface RootFields extends CaseFields {
	readonly after?: never;
	readonly workspace?: string;
}

/** Its Runs first send the messages of the Cases before it. */
interface ContinuingFields extends CaseFields {
	readonly after: Case;
	readonly workspace?: never;
}

interface CodeGradedRoot extends RootFields, CodeGraded {}
interface JudgedRoot extends RootFields, Judged {}
interface CodeGradedContinuation extends ContinuingFields, CodeGraded {}
interface JudgedContinuation extends ContinuingFields, Judged {}

export type RootCase = CodeGradedRoot | JudgedRoot;
export type ContinuingCase = CodeGradedContinuation | JudgedContinuation;
export type Case = RootCase | ContinuingCase;

/** The Cases whose messages a Run sends from the root Case to `last`. */
export function conversationOf<Own extends { readonly after?: Own | undefined }>(last: Own) {
	const messages: Writable<NonEmptyTuple<Own>> = [last];
	for (let { after } = last; typeof after !== 'undefined'; { after } = after) {
		messages.unshift(after);
	}
	return messages satisfies NonEmptyTuple<Own>;
}
