import { AscendoError } from '@ascendo/core';

/** The declaration of a plugin does not match its files or its code. */
export class DeclaredReadsError extends AscendoError {
	override readonly name = 'DeclaredReadsError';
	readonly plugin: string;

	constructor(plugin: string, problem: string) {
		super(
			`Check \`dangerouslyDeclaredReads\` for plugin \`${plugin}\` in \`+config.ts\`. ${problem}`,
		);
		this.plugin = plugin;
	}
}
