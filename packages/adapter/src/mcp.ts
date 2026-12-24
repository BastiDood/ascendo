import type { JudgeDatabase } from '@ascendo/core/harness';
import { z } from 'zod';

export type DatabaseTools = ReturnType<typeof databaseTools>;

/** Both MCP SDKs derive their listings and validate calls from the same Zod schemas. */
export function databaseTools(databases: ReadonlyMap<string, JudgeDatabase>) {
	const server = z.enum(databases.keys().toArray()).transform(id => {
		const database = databases.get(id);
		if (typeof database === 'undefined') throw new TypeError(`Unknown Fake Server \`${id}\`.`);
		return database;
	});

	return {
		describe: [
			'describe_database',
			{
				description:
					'Read SQLite definitions and comments about encoded values. Use `query_database` to verify rows.',
				inputSchema: z.strictObject({ server }),
				annotations: { readOnlyHint: true },
			},
		],
		query: [
			'query_database',
			{
				description:
					'Run one read-only SQLite `SELECT` on the final snapshot. Check `sqlite_schema` for structure. Correct errors and retry. A failed query cannot prove absence. Returns `columns` and `rows`. Large integers are strings. Blobs have a `hex` field.',
				inputSchema: z.strictObject({
					server,
					sql: z
						.string()
						.trim()
						.min(1, 'Provide one read-only SQLite `SELECT` statement.'),
				}),
				annotations: { readOnlyHint: true },
			},
		],
	} as const;
}
