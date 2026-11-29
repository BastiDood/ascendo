import { DatabaseSync } from 'node:sqlite';

import type { DatabaseAdapter, OpenDatabase } from '#adapter/database.ts';

import type { Insert, Server } from './discover/index.ts';

/** The database of one server in one session: the SQLite database, and what user code receives as `db`. */
export class Database implements Disposable {
	readonly client: DatabaseSync;
	readonly handle: unknown;

	constructor(client: DatabaseSync, handle: unknown) {
		this.client = client;
		this.handle = handle;
	}

	[Symbol.dispose]() {
		this.client.close();
	}
}

/** Each run deserializes a copy of this template, so that the DDL runs once per server, not once per run. */
export async function createTemplate(
	{ schema, stateful, sql }: Pick<Server, 'schema' | 'stateful' | 'sql'>,
	adapter: DatabaseAdapter | undefined,
) {
	// Discovery checked that a server with `+schema.ts` has an adapter.
	const statements = stateful && typeof adapter !== 'undefined' ? await adapter.ddl(schema) : [];

	using database = new DatabaseSync(':memory:');
	for (const statement of statements) database.exec(statement);
	if (typeof sql !== 'undefined') database.exec(sql);

	return database.serialize();
}

/** A copy of `template` with the rows of the world, which discovery resolved against the adapter. */
export function openDatabase(
	template: Uint8Array,
	server: Pick<Server, 'schema'>,
	inserts: readonly Insert[],
	adapter: DatabaseAdapter | undefined,
) {
	using guard = new DisposableStack();
	const client = guard.use(deserialize(template));
	const opened = openWith(client, server, adapter);
	for (const { table, rows } of inserts) {
		// An insert without values fails in a schema layer such as Drizzle.
		if (rows.length > 0) opened.insert(table, rows);
	}

	guard.move();
	return new Database(client, opened.handle);
}

export function restoreDatabase(
	snapshot: Uint8Array,
	server: Pick<Server, 'schema'>,
	adapter: DatabaseAdapter | undefined,
) {
	using guard = new DisposableStack();
	const client = guard.use(deserialize(snapshot));
	const { handle } = openWith(client, server, adapter);

	guard.move();
	return new Database(client, handle);
}

function deserialize(bytes: Uint8Array) {
	const client = new DatabaseSync(':memory:');
	client.deserialize(bytes);
	return client;
}

/** Without an adapter, user code receives the SQLite database itself, and discovery allowed no rows. */
function openWith(
	client: DatabaseSync,
	{ schema }: Pick<Server, 'schema'>,
	adapter: DatabaseAdapter | undefined,
) {
	return typeof adapter === 'undefined'
		? ({
				handle: client,
				insert(table) {
					throw new TypeError(
						`Table ${table} has rows, but the suite has no database adapter.`,
					);
				},
			} satisfies OpenDatabase)
		: adapter.open(client, schema);
}
