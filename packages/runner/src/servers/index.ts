import type { SchemaModule } from '@ascendo/core/database';
import type { ToolServer } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import type { Database, ServerDatabase } from '#database/index.ts';

import {
	ServedResources,
	type ResourceCatalog,
	type FakeResourceError,
} from './resources/index.ts';
import {
	bindTools,
	type FakeToolError,
	type FaultedTool,
	type NamedTool,
	type ToolListing,
} from './tools/index.ts';

export { digestDatabase, digestServer } from './digest.ts';
export { ResourcesModule } from './resources/index.ts';
export { HandlerModule, ToolModule, listTools } from './tools/index.ts';
export type { FaultedTool };

export interface Server {
	readonly database: ServerDatabase;
	/** The MCP server name, which a plugin that declares the server names too. */
	readonly id: string;
	readonly schema: SchemaModule;
	/** The statements that create the tables of `+schema.ts`. Absent without that file. */
	readonly ddl?: () => Promise<readonly string[]>;
	/** `+schema.sql`, the statements that Drizzle cannot define, such as virtual tables and triggers. */
	readonly sql?: string;
	readonly tools: readonly NamedTool[];
	readonly resources?: ResourceCatalog;
}

/** The Chain Key uses the common digest. The Pin uses the full digest. Each Session checks the handlers it ran. */
export interface DigestedServer extends Server {
	/** The answer to `tools/list`, which both digests cover. */
	readonly listing: ToolListing;
	readonly digest: string;
	readonly full: string;
	/** The files outside its directory that `full` covers through an import. */
	readonly external: readonly string[];
	/** The digest of each Tool handler by its path. */
	readonly handlers: ReadonlyMap<string, string>;
}

export interface OpenServer {
	readonly server: DigestedServer;
	readonly tools: readonly FaultedTool<NamedTool>[];
	readonly database: Database;
}

type OnFailure = (error: FakeToolError | FakeResourceError) => void;

/** Bind one Fake Server to a Session. Only Tools contribute to its call record. */
export function bindServer(
	{ server: { id, resources, listing }, tools, database }: OpenServer,
	credential: string,
	onFailure: OnFailure,
	nextSequence: () => number,
) {
	const { call, calls, executed } = bindTools(
		{ id, tools, db: database.handle, nextSequence },
		credential,
		onFailure,
	);
	const server: Writable<ToolServer> = { id, tools: listing, call };
	if (typeof resources !== 'undefined') {
		server.resources = new ServedResources(id, resources, database, onFailure);
	}
	return { server, calls, executed };
}
