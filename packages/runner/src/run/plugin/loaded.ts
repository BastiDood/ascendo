import type { LoadedPlugin } from '@ascendo/core/harness';

/** The Plugins of one Plugin Source. */
export interface LoadedSource<Loaded extends LoadedPlugin = LoadedPlugin> {
	/** The directory of the marketplace or the parent of the one Plugin. */
	readonly root: string;
	/** The files that tell a Harness where each Plugin is, as POSIX paths below the root. */
	readonly files: readonly string[];
	readonly plugins: readonly Loaded[];
}
