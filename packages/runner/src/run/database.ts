import { DatabaseSync, constants } from 'node:sqlite';

import type { DatabaseProvider, Row, SchemaModule } from '@ascendo/core/database';
import type { Promisable } from 'type-fest';

const {
	SQLITE_DELETE,
	SQLITE_DENY,
	SQLITE_FUNCTION,
	SQLITE_INSERT,
	SQLITE_OK,
	SQLITE_PRAGMA,
	SQLITE_READ,
	SQLITE_RECURSIVE,
	SQLITE_SAVEPOINT,
	SQLITE_SELECT,
	SQLITE_TRANSACTION,
	SQLITE_UPDATE,
} = constants;

export interface Insert {
	readonly table: string;
	readonly rows: readonly Row[];
}

interface Schema {
	readonly schema: SchemaModule;
	readonly stateful: boolean;
	readonly sql?: string;
}

export interface DatabaseTemplate {
	readonly bytes: Uint8Array;
	readonly ddl: string | undefined;
}

/** Each Session deserializes a copy. The DDL runs once per Fake Server. */
export async function createTemplate(
	{ schema, stateful, sql }: Schema,
	adapter?: DatabaseProvider,
) {
	// Discovery checked that a server with `+schema.ts` has an adapter.
	const statements = stateful && typeof adapter !== 'undefined' ? await adapter.ddl(schema) : [];

	using database = new DatabaseSync(':memory:');
	for (const statement of statements) database.exec(statement);

	if (typeof sql !== 'undefined') database.exec(sql);

	let ddl: string | undefined;
	if (stateful) ddl = statements.join('\n').trim();

	return { bytes: database.serialize(), ddl } satisfies DatabaseTemplate;
}

/** A Fake Server uses the same schema and adapter for its World, Recordings, and read-only copies. */
export class ServerDatabase {
	readonly #adapter: DatabaseProvider | undefined;
	readonly #schema: SchemaModule;

	constructor(schema: SchemaModule, adapter?: DatabaseProvider) {
		this.#adapter = adapter;
		this.#schema = schema;
	}

	open(
		scope: Pick<DisposableStack, 'use'>,
		bytes: Uint8Array,
		start: readonly Insert[] | 'read-only' = [],
	) {
		const client = scope.use(new DatabaseSync(':memory:'));
		client.deserialize(bytes);
		const opened = this.#adapter?.open(client, this.#schema);

		if (start === 'read-only') {
			client.exec('PRAGMA query_only = ON');
		} else {
			if (typeof opened !== 'undefined') {
				for (const { table, rows } of start) {
					if (rows.length > 0) opened.insert(table, rows);
				}
			}
			client.setAuthorizer(authorizeHandler);
		}

		return new Database(client, typeof opened === 'undefined' ? client : opened.handle, this);
	}
}

/** The template owns the schema. Tool handlers can change rows within transactions. */
function authorizeHandler(action: number, name: string | null) {
	switch (action) {
		case SQLITE_SELECT:
		case SQLITE_READ:
		case SQLITE_FUNCTION:
		case SQLITE_RECURSIVE:
		case SQLITE_INSERT:
		case SQLITE_UPDATE:
		case SQLITE_DELETE:
		case SQLITE_TRANSACTION:
		case SQLITE_SAVEPOINT:
			return SQLITE_OK;
		case SQLITE_PRAGMA:
			// FTS5 checks the data version when it opens an existing index.
			if (name === 'data_version') return SQLITE_OK;
	}
	return SQLITE_DENY;
}

/** The live database of a Fake Server in one Session. */
export class Database {
	readonly client: DatabaseSync;
	readonly handle: unknown;
	readonly #source: ServerDatabase;

	constructor(client: DatabaseSync, handle: Database['handle'], source: ServerDatabase) {
		this.client = client;
		this.handle = handle;
		this.#source = source;
	}

	/** A reader that never accesses `db` pays for no copy. The copy lives until the reader settles. */
	async withSnapshot<Result>(
		read: (snapshot: { readonly db: Database['handle'] }) => Promisable<Result>,
	) {
		using scope = new DisposableStack();
		const source = this.#source;
		const { client } = this;
		let copy: Database | undefined;
		return await read({
			get db() {
				if (scope.disposed) throw new ReferenceError('The Resource read has ended.');
				copy ??= source.open(scope, client.serialize(), 'read-only');
				return copy.handle;
			},
		});
	}
}
