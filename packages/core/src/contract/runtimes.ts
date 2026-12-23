import type { ArrayElement, Get, IsNever, UnknownArray } from 'type-fest';

import type { Register } from './servers.ts';

/** Each harness adapter augments this with the key of its Runtime, such as `claude` for Claude Code. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Runtimes {}

/** The key of a Runtime that an adapter registered; any string while no adapter registers one. */
export type Runtime =
	IsNever<keyof Runtimes> extends true ? string : Extract<keyof Runtimes, string>;

interface SuiteHarness<H> {
	readonly config: { readonly harness: H };
}

type RuntimeOf<H> = Get<H extends UnknownArray ? ArrayElement<H> : H, 'runtime'>;

/** The Runtimes of the harnesses in the registered Suite configuration. */
export type SuiteRuntime = Register extends SuiteHarness<infer H> ? RuntimeOf<H> : Runtime;
