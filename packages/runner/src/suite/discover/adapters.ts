import { AscendoError } from '@ascendo/core';

/** A suite file needs a database adapter, which `+config.ts` does not set. */
export class MissingAdapterError extends AscendoError {
	override readonly name = 'MissingAdapterError';
	/** What needs the adapter. */
	readonly need: string;

	constructor(need: string) {
		super(
			`${need}. \`+config.ts\` must therefore set \`database\`, such as \`DRIZZLE\` from \`@ascendo/state-drizzle\`.`,
		);
		this.need = need;
	}
}
