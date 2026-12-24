import { AscendoError } from '@ascendo/core';

import type { ConfigExport } from './parse.ts';

/** A suite file needs a database adapter, which `+config.ts` does not set. */
export class MissingAdapterError extends AscendoError {
	override readonly name = 'MissingAdapterError';

	constructor(need: string) {
		super(
			`${need}. \`+config.ts\` must therefore set \`database\`, such as \`DRIZZLE\` from \`@ascendo/state-drizzle\`.`,
		);
	}
}

/** The servers as the adapter check sees them. */
export interface AdaptedServer {
	readonly id: string;
	/** The server has a `+schema.ts`. */
	readonly stateful: boolean;
}

/** Fails before any session, so that a missing adapter never surfaces mid-run. */
export function checkAdapters(
	servers: Iterable<AdaptedServer>,
	database?: ConfigExport['database'],
) {
	if (typeof database !== 'undefined') return;

	const stateful = Iterator.from(servers).find(({ stateful }) => stateful);
	if (typeof stateful !== 'undefined') {
		throw new MissingAdapterError(`Server \`${stateful.id}\` has a \`+schema.ts\``);
	}
}
