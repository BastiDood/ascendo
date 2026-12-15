import type { JsonValue } from 'type-fest';

import type { Runtime, Runtimes } from './runtimes.ts';
import type { Register } from './servers.ts';

/** One redacted line. Only its text preserves JSON number spelling. */
export interface NativeEntry {
	readonly text: string;
	readonly value: JsonValue;
}

export interface NativeTranscript {
	readonly id: string;
	/** Omitted when the transcript itself gives no reliable inherited boundary. */
	readonly inherited?: number;
	readonly read: () => Promise<readonly NativeEntry[]>;
}

export interface NativeSources {
	readonly main?: string;
	readonly log: () => Promise<readonly NativeEntry[]>;
	readonly transcripts: ReadonlyMap<string, NativeTranscript>;
}

interface NamedRuntime<R extends Runtime> {
	readonly runtime: R;
}

interface SuiteHarness<H> {
	readonly config: { readonly harness: H };
}

type RuntimeOf<H> = H extends readonly (infer Item)[]
	? RuntimeOf<Item>
	: H extends NamedRuntime<infer R>
		? R
		: Runtime;
type Selected = Register extends SuiteHarness<infer H> ? RuntimeOf<H> : Runtime;

interface NativeFor<R extends Runtime> extends NativeSources, NamedRuntime<R> {
	readonly decode: (entry: NativeEntry) => R extends keyof Runtimes ? Runtimes[R] : JsonValue;
}

export type NativeEvidence = NativeEvidenceFor<Selected>;
export type NativeEvidenceFor<Selection extends Runtime> = {
	readonly [R in Selection]: NativeFor<R>;
}[Selection];
