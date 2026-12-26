import { DatabaseSync, constants } from 'node:sqlite';

import type { DatabaseProvider, Row, Seeder } from '@ascendo/core/database';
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
	readonly seed: Seeder;
	readonly rows: readonly Row[];
}

export interface DatabaseTemplate {
	readonly bytes: Uint8Array;
	/** The statements that create the tables of `+schema.ts`. Absent without that file. */
	readonly ddl: string | undefined;
}

/** What creates the tables of one Fake Server. */
export interface DatabaseDefinition {
	/** The statements that create the tables of `+schema.ts`. Absent without that file. */
	readonly ddl?: () => Promise<readonly string[]>;
	/** `+schema.sql`, the statements that Drizzle cannot define, such as virtual tables and triggers. */
	readonly sql?: string;
}

/** Each Session deserializes a copy. The DDL runs once per Fake Server. */
export async function createTemplate({ ddl, sql }: DatabaseDefinition) {
	const statements = await ddl?.();

	using database = new DatabaseSync(':memory:');
	if (typeof statements !== 'undefined') {
		for (const statement of statements) database.exec(statement);
	}
	if (typeof sql !== 'undefined') database.exec(sql);

	return {
		bytes: database.serialize(),
		ddl: statements?.join('\n').trim(),
	} satisfies DatabaseTemplate;
}

/** A Fake Server uses the same adapter for its World, its later states, and read-only copies. */
export class ServerDatabase {
	readonly #adapter: DatabaseProvider | undefined;

	constructor(adapter?: DatabaseProvider) {
		this.#adapter = adapter;
	}

	open(
		scope: Pick<DisposableStack, 'use'>,
		bytes: Uint8Array,
		start: readonly Insert[] | 'read-only' = [],
	) {
		const client = scope.use(new DatabaseSync(':memory:'));
		client.deserialize(bytes);
		const handle = this.handleOf(client);

		if (start === 'read-only') {
			client.exec('PRAGMA query_only = ON');
		} else {
			for (const { seed, rows } of start) if (rows.length > 0) seed(client, rows);
			client.setAuthorizer(authorizeHandler);
		}

		return new Database(client, handle, this);
	}

	/** What the code of the Suite gets as its database. */
	handleOf(client: DatabaseSync) {
		return typeof this.#adapter === 'undefined' ? client : this.#adapter.open(client);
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
