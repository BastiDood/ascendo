/** Each harness adapter augments this with the key of its Runtime, such as `claude` for Claude Code. */
// oxlint-disable-next-line typescript/no-empty-object-type -- filled in by declaration merging
export interface Runtimes {}

/** The key of a Runtime that an adapter registered; any string while no adapter registers one. */
export type Runtime = [keyof Runtimes] extends [never] ? string : Extract<keyof Runtimes, string>;
