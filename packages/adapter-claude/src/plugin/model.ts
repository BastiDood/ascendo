import { PluginSourceError, type PluginFiles, type PluginModel } from '@ascendo/core/adapter';

const MANIFEST = '.claude-plugin/plugin.json';

/** Without a Claude manifest and without a marketplace entry, Claude Code names a plugin by its directory. */
export class PluginDirectoryError extends PluginSourceError {
	override readonly name = 'PluginDirectoryError';
	readonly directory: string;

	constructor(plugin: string, directory: string) {
		super(
			plugin,
			`is in the directory \`${directory}\`. Without \`${MANIFEST}\`, Claude Code names a plugin by its directory.`,
		);
		this.directory = directory;
	}
}

/**
 * How Claude Code consumes a plugin: every part is surface. Without a Claude manifest and without a
 * marketplace entry, the directory of the plugin must have its name.
 */
export function model({ name, directory, files, entry }: PluginFiles) {
	if (typeof entry !== 'undefined' || files.has(MANIFEST) || directory === name) {
		return { units: [], executes: false, roots: [] } satisfies PluginModel;
	}
	throw new PluginDirectoryError(name, directory);
}
