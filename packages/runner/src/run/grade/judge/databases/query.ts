import { DatabaseSync, constants as SQL } from 'node:sqlite';

const FUNCTIONS = new Set([
	'abs',
	'avg',
	'coalesce',
	'count',
	'date',
	'datetime',
	'glob',
	'group_concat',
	'hex',
	'ifnull',
	'instr',
	'json',
	'json_array_length',
	'json_extract',
	'json_type',
	'json_valid',
	'julianday',
	'length',
	'like',
	'lower',
	'ltrim',
	'max',
	'min',
	'nullif',
	'replace',
	'round',
	'rtrim',
	'strftime',
	'substr',
	'substring',
	'sum',
	'time',
	'total',
	'trim',
	'typeof',
	'unixepoch',
	'upper',
	'->',
	'->>',
]);

/** The Judge can read one private in-memory copy. No path or attached database crosses this boundary. */
export function querySnapshot(bytes: Uint8Array, sql: string) {
	using database = new DatabaseSync(':memory:', {
		allowExtension: false,
		defensive: true,
		readBigInts: true,
		returnArrays: true,
	});
	database.deserialize(bytes);
	database.exec('PRAGMA temp_store=MEMORY');
	database.exec('PRAGMA trusted_schema=OFF');
	database.exec('PRAGMA query_only=ON');
	database.setAuthorizer(authorize);

	const statement = database.prepare(sql);
	if (statement.sourceSQL !== sql) throw new RangeError('Use one SQLite `SELECT` statement.');

	const columns = statement.columns().map(({ name }) => name);
	return JSON.stringify({ columns, rows: statement.all() }, encodeValue);
}

/** SQLite reports a column-free read such as `COUNT(*)` without a database name. */
function authorize(
	action: number,
	_table: unknown,
	detail: string | null,
	database: string | null,
) {
	switch (action) {
		case SQL.SQLITE_SELECT:
			return SQL.SQLITE_OK;
		case SQL.SQLITE_READ:
			if (database === 'main' || (database === null && detail === '')) return SQL.SQLITE_OK;
			break;
		case SQL.SQLITE_FUNCTION:
			if (detail !== null && FUNCTIONS.has(detail)) return SQL.SQLITE_OK;
			break;
	}
	return SQL.SQLITE_DENY;
}

function encodeValue(_key: string, value: unknown) {
	if (typeof value === 'bigint') {
		const number = Number(value);
		return Number.isSafeInteger(number) ? number : value.toString();
	}
	if (value instanceof Uint8Array) return { hex: Buffer.from(value).toString('hex') };
	return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
}
