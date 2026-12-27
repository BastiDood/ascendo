import { AscendoError } from '@ascendo/core';
import type { DatabaseProvider, SchemaModule } from '@ascendo/core/database';

import type { Insert } from '#database/index.ts';
import type { FaultedTool } from '#servers/index.ts';

import { MissingAdapterError } from './adapters.ts';
import type { WorldExport } from './parse/index.ts';
import type { ServerSelection } from './servers.ts';

export interface WorldReference {
	/** The case or conversation whose world names the reference. */
	readonly owner: string;
	readonly server: string;
	readonly kind: 'server' | 'tool' | 'table';
	readonly identifier: string;
}

export class WorldReferenceError extends AscendoError implements WorldReference {
	override readonly name = 'WorldReferenceError';
	readonly owner: string;
	readonly server: string;
	readonly kind: WorldReference['kind'];
	readonly identifier: string;

	constructor({ owner, server, kind, identifier }: WorldReference) {
		const target = kind === 'server' ? identifier : `${server}.${identifier}`;
		super(`${owner}: the world names an unknown ${kind} \`${target}\`.`);
		this.owner = owner;
		this.server = server;
		this.kind = kind;
		this.identifier = identifier;
	}
}

/** A world seeds a server that the sessions that start from it do not get. */
export class ExcludedServerError extends AscendoError {
	override readonly name = 'ExcludedServerError';
	readonly owner: string;
	readonly server: string;

	constructor(owner: string, server: string) {
		super(`${owner} does not get the server \`${server}\`. Its world seeds that server.`);
		this.owner = owner;
		this.server = server;
	}
}

export interface ViewRows {
	readonly owner: string;
	readonly server: string;
	readonly view: string;
}

/** A view of `+schema.ts` can be read but takes no rows. */
export class ViewRowsError extends AscendoError implements ViewRows {
	override readonly name = 'ViewRowsError';
	readonly owner: string;
	readonly server: string;
	readonly view: string;

	constructor({ owner, server, view }: ViewRows) {
		super(
			`${owner}: the world seeds \`${server}.${view}\`. It is not a table and takes no rows.`,
		);
		this.owner = owner;
		this.server = server;
		this.view = view;
	}
}

export interface WorldTool {
	readonly name: string;
}

export interface WorldServer {
	readonly id: string;
	readonly schema: SchemaModule;
	readonly tools: readonly WorldTool[];
}

type ServerWorld = WorldExport[string];

export interface ServerStart<Server extends WorldServer> {
	readonly server: Server;
	readonly inserts: readonly Insert[];
	readonly tools: readonly FaultedTool<Server['tools'][number]>[];
}

/**
 * One start for every server of the set in suite order. A run thus never looks a server up.
 * A view of `+schema.ts` cannot take rows. A world that seeds one thus fails here instead of
 * mid-run. Only a database adapter inserts rows. A world with rows thus needs one.
 */
export function resolveWorld<Server extends WorldServer>(
	owner: string,
	world: WorldExport,
	{ suite, set }: ServerSelection<Server>,
	database?: Pick<DatabaseProvider, 'seederOf'>,
) {
	const known = new Set(suite.values().map(({ id }) => id));
	const own = new Set(set.values().map(({ id }) => id));
	for (const server of Object.keys(world)) {
		if (!known.has(server)) {
			throw new WorldReferenceError({ owner, server, kind: 'server', identifier: server });
		}
		if (!own.has(server)) throw new ExcludedServerError(owner, server);
	}

	return set.map(server => resolveServer(owner, server, world[server.id], database));
}

function resolveServer<Server extends WorldServer>(
	owner: string,
	server: Server,
	world: ServerWorld | undefined,
	database?: Pick<DatabaseProvider, 'seederOf'>,
) {
	// A world seeds only the servers that it names. It seeds only the tables and faults that it lists.
	const { rows = {}, faults: listed = {} } = world ?? {};
	// A tool can have the name of an inherited property, such as `constructor`.
	const faults = new Map(Object.entries(listed));
	const names = new Set(server.tools.values().map(({ name }) => name));
	for (const tool of faults.keys()) {
		if (!names.has(tool)) {
			throw new WorldReferenceError({
				owner,
				server: server.id,
				kind: 'tool',
				identifier: tool,
			});
		}
	}

	const inserts = Object.entries(rows).map(([name, values]) => {
		if (typeof database === 'undefined') {
			throw new MissingAdapterError(`${owner} seeds rows of server \`${server.id}\``);
		}

		const table = server.schema[name];
		const seed = database.seederOf(table);
		if (typeof seed !== 'undefined') return { seed, rows: values };
		throw typeof table === 'undefined'
			? new WorldReferenceError({
					owner,
					server: server.id,
					kind: 'table',
					identifier: name,
				})
			: new ViewRowsError({ owner, server: server.id, view: name });
	});

	// Typed by the suite server, so that each start keeps the full tool of the suite and not only its name.
	const list: readonly Server['tools'][number][] = server.tools;
	return { server, inserts, tools: faultTools(faults, list) } satisfies ServerStart<Server>;
}

/** A tool that the world names no faults for answers every call. */
function faultTools<Tool extends WorldTool>(
	faults: ReadonlyMap<string, NonNullable<ServerWorld['faults']>[string]>,
	tools: readonly Tool[],
) {
	return tools.map(
		tool => ({ tool, faults: faults.get(tool.name) ?? [] }) satisfies FaultedTool<Tool>,
	);
}
