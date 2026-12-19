import { DatabaseSync } from 'node:sqlite';

import type { DatabaseAdapter, Row, SchemaModule } from '@ascendo/core/database';

export interface Insert {
	readonly table: string;
	readonly rows: readonly Row[];
}

interface Schema {
	readonly schema: SchemaModule;
	readonly stateful: boolean;
	readonly sql?: string;
}

/** Each Session deserializes a copy. The DDL runs once per Fake Server. */
export async function createTemplate(
	{ schema, stateful, sql }: Schema,
	adapter: DatabaseAdapter | undefined,
) {
	// Discovery checked that a server with `+schema.ts` has an adapter.
	const statements = stateful && typeof adapter !== 'undefined' ? await adapter.ddl(schema) : [];

	using database = new DatabaseSync(':memory:');
	for (const statement of statements) database.exec(statement);

	if (typeof sql !== 'undefined') database.exec(sql);

	return database.serialize();
}

/** A Fake Server uses the same schema and adapter for its World, Recordings, and read-only copies. */
export class ServerDatabase {
	readonly #adapter: DatabaseAdapter | undefined;
	readonly #schema: SchemaModule;

	constructor(schema: SchemaModule, adapter?: DatabaseAdapter) {
		this.#adapter = adapter;
		this.#schema = schema;
	}

	open(bytes: Uint8Array, start: readonly Insert[] | 'read-only' = []) {
		using guard = new DisposableStack();
		const client = guard.use(new DatabaseSync(':memory:'));
		client.deserialize(bytes);
		const opened = this.#adapter?.open(client, this.#schema);

		if (start === 'read-only') {
			client.exec('PRAGMA query_only = ON');
		} else if (typeof opened !== 'undefined') {
			for (const { table, rows } of start) {
				if (rows.length > 0) opened.insert(table, rows);
			}
		}

		guard.move();
		return new Database(client, typeof opened === 'undefined' ? client : opened.handle, this);
	}
}

/** The live database of a Fake Server in one Session. */
export class Database implements Disposable {
	readonly client: DatabaseSync;
	readonly handle: unknown;
	readonly #source: ServerDatabase;

	constructor(client: DatabaseSync, handle: unknown, source: ServerDatabase) {
		this.client = client;
		this.handle = handle;
		this.#source = source;
	}

	/** A reader that never accesses `db` pays for no copy. The copy lives until the reader settles. */
	async withSnapshot<Result>(
		read: (snapshot: { readonly db: unknown }) => Result | Promise<Result>,
	) {
		using scope = new DisposableStack();
		const source = this.#source;
		const { client } = this;
		let copy: Database | undefined;
		return await read({
			get db() {
				if (scope.disposed) throw new ReferenceError('The Resource read has ended.');
				copy ??= scope.use(source.open(client.serialize(), 'read-only'));
				return copy.handle;
			},
		});
	}

	[Symbol.dispose]() {
		this.client.close();
	}
}
