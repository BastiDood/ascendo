import { constants, type DatabaseSync, type DatabaseSyncOptions } from 'node:sqlite';

const { SQLITE_DENY, SQLITE_FUNCTION, SQLITE_OK, SQLITE_READ, SQLITE_SELECT } = constants;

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

type OpenDatabase = (options: DatabaseSyncOptions) => DatabaseSync;

/** The Judge can read the main database. No path or attached database crosses this boundary. */
export function queryDatabase(open: OpenDatabase, sql: string) {
	using database = open({
		allowExtension: false,
		defensive: true,
		readBigInts: true,
		returnArrays: true,
	});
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
		case SQLITE_SELECT:
			return SQLITE_OK;
		case SQLITE_READ:
			if (database === 'main' || (database === null && detail === '')) return SQLITE_OK;
			break;
		case SQLITE_FUNCTION:
			if (detail !== null && FUNCTIONS.has(detail)) return SQLITE_OK;
			break;
	}
	return SQLITE_DENY;
}

function encodeValue(_key: string, value: unknown) {
	if (typeof value === 'bigint') {
		const number = Number(value);
		return Number.isSafeInteger(number) ? number : value.toString();
	}
	if (value instanceof Uint8Array) return { hex: Buffer.from(value).toString('hex') };
	return typeof value === 'number' && !Number.isFinite(value) ? String(value) : value;
}
