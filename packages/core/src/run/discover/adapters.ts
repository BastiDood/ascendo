import { AscendoError } from '#errors.ts';

import type { ConfigExport } from './parse.ts';

/** A suite file needs an adapter that `+config.ts` does not name. */
export class MissingAdapterError extends AscendoError {
	override readonly name = 'MissingAdapterError';
	readonly key: 'database' | 'mcp';

	constructor(key: MissingAdapterError['key'], need: string, example: string) {
		super(`${need}, so +config.ts must set ${key}, such as ${example}.`);
		this.key = key;
	}
}

/** The servers as the adapter checks see them. */
export interface AdaptedServer {
	readonly id: string;
	/** The server has a `+schema.ts`. */
	readonly stateful: boolean;
}

/** Fails before any session, so that a missing adapter never surfaces mid-run. */
export function checkAdapters(config: ConfigExport, servers: readonly AdaptedServer[]) {
	const stateful = servers.find(({ stateful: hasSchema }) => hasSchema);
	if (typeof stateful !== 'undefined' && typeof config.database === 'undefined') {
		throw new MissingAdapterError(
			'database',
			`Server ${stateful.id} has a +schema.ts`,
			'DRIZZLE from @ascendo/drizzle',
		);
	}

	const [first] = servers;
	if (typeof first === 'undefined' || config.harness.reach === 'process') return;
	if ('mcp' in config && typeof config.mcp !== 'undefined') return;

	throw new MissingAdapterError(
		'mcp',
		`The harness reaches the servers at an endpoint and the suite has server ${first.id}`,
		'MCP from @ascendo/mcp',
	);
}
