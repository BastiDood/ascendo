import { parse } from 'yaml';

/** The front matter keys that shape a unit. */
export interface Attributes {
	/** `name` as text. It is empty when missing. */
	readonly name: string;
	/** A non-blank `description`. Without one, Claude Code describes the unit by its body. */
	readonly described: boolean;
	readonly paths: boolean;
	readonly hooks: boolean;
	/** The skills that an agent preloads. */
	readonly skills: readonly string[];
}

const DELIMITER = '---';
/** An entry that preloads every skill. */
const ALL = '*';
/** The characters at which Claude Code splits an entry of `skills`. */
const SEPARATORS = [',', ' '];

/** Throws a `YAMLParseError` for YAML that does not parse. Claude Code also merges `<<`. */
export function attributesOf(front: string) {
	if (front === '') return attributesOfDocument({});

	const yaml = front.slice(front.indexOf('\n') + 1, front.lastIndexOf(DELIMITER));
	return attributesOfDocument(parse(yaml, { merge: true, logLevel: 'error' }));
}

/** The attributes of a parsed front matter. A key with a `null` value is missing. Throws a `SyntaxError` for a value of the wrong shape. */
export function attributesOfDocument(document: unknown) {
	const table = new Map<string, unknown>(
		typeof document === 'object' && document !== null
			? Object.entries(document).filter(([, value]) => value !== null)
			: [],
	);
	return {
		name: textOf(table, 'name'),
		described: textOf(table, 'description').trim() !== '',
		paths: table.has('paths'),
		hooks: table.has('hooks'),
		skills: skillsOf(table.get('skills')),
	} satisfies Attributes;
}

/** A text value. It is empty when missing. */
function textOf(table: ReadonlyMap<string, unknown>, key: string) {
	const value = table.get(key) ?? '';
	if (typeof value !== 'string') throw new SyntaxError(`\`${key}\` is no text.`);
	return value;
}

/** A skill name or a list of skill names. Claude Code would split or trim any other entry. */
function skillsOf(value: unknown) {
	if (typeof value === 'undefined') return [];
	const entries: readonly unknown[] = Array.isArray(value) ? value : [value];
	const names = entries.filter(entry => typeof entry === 'string').filter(name => isName(name));
	if (names.length !== entries.length) {
		throw new SyntaxError('`skills` holds an entry that is no single skill name.');
	}
	return names.includes(ALL) ? [ALL] : names;
}

function isName(name: string) {
	return (
		name !== '' &&
		name.trim() === name &&
		!SEPARATORS.some(separator => name.includes(separator))
	);
}
