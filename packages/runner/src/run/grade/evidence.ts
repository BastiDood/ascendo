import type { Thread, Trace } from '@ascendo/core';
import type { JudgeRun } from '@ascendo/core/harness';

import type { Recording } from '#run/history/index.ts';

/** The rendering version enters the judgement key. Increment it when the visible format changes. */
export const JUDGE_RENDERING = 4;

/** Relative to the shared copy. Every Vote gets the index, main conversation, events, and Workspace. */
export const TRANSCRIPT = '+transcript.jsonl';
export const WORKSPACE = '+workspace';
export const EVIDENCE_INDEX = '+evidence.json';
export const EVENTS = '+events.jsonl';
export const CALLS = '+calls.jsonl';
export const RECORDINGS = '+recordings';
export const DATABASES = '+databases';

/** Store sources for the current Attempt. Never expose these paths to the Judge. */
export interface Evidence {
	/** The entry of the Attempt. */
	readonly directory: string;
	readonly transcript: string;
	readonly workspace: string;
}

/** Empty collections are observations. An unavailable source cannot establish absence. */
export type Source<T> = Available<T> | Unavailable;

interface Available<T> {
	readonly available: true;
	readonly value: T;
}

interface Unavailable {
	readonly available: false;
	readonly reason: string;
}

export interface IndexedThread extends Thread {
	/** Dispatch numbers linked by the normalized trace. */
	readonly dispatches?: readonly number[];
}

/** Paths in the index are relative to the shared root. Thread IDs are local to one Session. */
export interface SessionEvidence extends Pick<Trace, 'main' | 'gaps'> {
	readonly threads: readonly IndexedThread[];
	/** JSONL of Trace events in observed order within each source. */
	readonly events: string;
	/** JSONL of Trace dispatches in dispatch order. */
	readonly calls: string;
}

/** The Runner resolves these once in root-to-parent order for both kinds of Grader. */
export interface Ancestor {
	readonly turn: string;
	readonly recording: Pick<Recording, 'directory' | 'digest'>;
}

/** Only relative paths and scrubbed metadata cross into the Judge working directory. */
export interface EvidenceIndex {
	readonly version: typeof JUDGE_RENDERING;
	readonly current: SessionEvidence;
	readonly ancestors: Source<
		readonly {
			readonly turn: string;
			readonly session: Source<SessionEvidence>;
		}[]
	>;
	readonly databases: Source<Readonly<Record<string, Source<DatabaseEvidence>>>>;
}

/** Paths relative to the shared copy for one connected Fake Server. */
export interface DatabaseEvidence {
	readonly snapshot: string;
	readonly schema: Source<string>;
}

/** Only an isolated shell may access the shared copy alongside private Vote scratch. */
export interface VoteAccess extends Pick<JudgeRun, 'cwd' | 'temp'> {
	readonly shell: 'disabled' | 'isolated';
}

/** Keep data out of the trusted instructions. Neither the source nor its contents supply markup. */
export function evidenceElement(source: string, text: string) {
	return `<evidence trust="untrusted" source="${escapeXml(source)}">${escapeXml(text)}</evidence>`;
}

function escapeXml(value: string) {
	let escaped = '';
	for (const character of value.toWellFormed()) escaped += xmlCharacter(character);
	return escaped;
}

function xmlCharacter(character: string) {
	switch (character) {
		case '&':
			return '&amp;';
		case '<':
			return '&lt;';
		case '>':
			return '&gt;';
		case '"':
			return '&quot;';
		case "'":
			return '&apos;';
		case '\t':
			return '&#9;';
		case '\n':
			return '&#10;';
		case '\r':
			return '&#13;';
		case '\uFFFE':
		case '\uFFFF':
			return '\uFFFD';
		default:
			return character < ' ' ? '\uFFFD' : character;
	}
}
