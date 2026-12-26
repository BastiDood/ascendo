import { hostname, userInfo } from 'node:os';

type NameKind = (typeof KINDS)[number];
const KINDS = ['user', 'hostname', 'computer'] as const;

/** The names that identify this machine and its user. */
export type MachineNames = Readonly<Record<NameKind, string>>;

export function machineNames() {
	const { username } = userInfo();
	const full = hostname();
	// The full name of a Mac is such as `anas-laptop.local`. Most tools print only the first part.
	const [computer = full] = full.split('.');
	return { user: username, hostname: full, computer } satisfies MachineNames;
}

/** Every placeholder starts with it. */
export const OPEN = '{{ascendo:';
/** A placeholder can hold the name of a plugin. */
const LONGEST_PLACEHOLDER = 128;

/** One name with the spellings that a reader gets back as they were. */
export interface NameSearch {
	readonly lower: string;
	/** Stands for the name as the machine spells it and for any other letter case. */
	readonly native: string;
	readonly forms: readonly { readonly placeholder: string; readonly name: string }[];
}

/** An empty name would match everywhere. */
export function searchesOf(names: MachineNames) {
	return KINDS.reduce<NameSearch[]>((searches, kind) => {
		const name = names[kind];
		if (name === '') return searches;

		const lower = name.toLowerCase();
		const native = `${OPEN}${kind}}}`;
		const forms = [
			{ placeholder: native, name },
			{ placeholder: `${OPEN}${kind}:lower}}`, name: lower },
			{ placeholder: `${OPEN}${kind}:upper}}`, name: name.toUpperCase() },
			{
				placeholder: `${OPEN}${kind}:capitalized}}`,
				name: lower.charAt(0).toUpperCase() + lower.slice(1),
			},
		];
		searches.push({ lower, native, forms });
		return searches;
	}, []);
}

export function withoutNames(text: string, searches: readonly NameSearch[]) {
	const found = occurrences(text, searches);
	if (found.length === 0) return text;

	found.sort(({ at: a, length: x }, { at: b, length: y }) => (a === b ? y - x : a - b));
	let result = '';
	let done = 0;
	for (const { at, length, search } of found) {
		if (at < done) continue;

		const written = text.slice(at, at + length);
		const { placeholder = search.native } =
			search.forms.find(({ name }) => name === written) ?? {};
		result += text.slice(done, at) + placeholder;
		done = at + length;
	}
	return result + text.slice(done);
}

interface Occurrence {
	readonly at: number;
	readonly length: number;
	readonly search: NameSearch;
}

function occurrences(text: string, searches: Iterable<NameSearch>) {
	const own = foldCase(text);
	const found: Occurrence[] = [];
	for (const search of searches) {
		const { lower } = search;
		const { length } = lower;
		for (let at = own.indexOf(lower); at !== -1; at = own.indexOf(lower, at + 1)) {
			if (
				startsWord(own, at) &&
				!isWord(own.charAt(at + length)) &&
				!insidePlaceholder(own, at)
			) {
				found.push({ at, length, search });
			}
		}
	}
	return found;
}

/** Each position stays the same. The lowercase form of a few letters is longer. */
function foldCase(text: string) {
	const lower = text.toLowerCase();
	if (lower.length === text.length) return lower;

	let folded = '';
	for (let index = 0; index < text.length; ++index) {
		const letter = text.charAt(index);
		const small = letter.toLowerCase();
		folded += small.length === 1 ? small : letter;
	}
	return folded;
}

/** The words of a placeholder, such as `host`, are no names. */
function insidePlaceholder(text: string, at: number) {
	const before = text.slice(Math.max(at - LONGEST_PLACEHOLDER, 0), at);
	return before.lastIndexOf(OPEN) > before.lastIndexOf('}}');
}

/** In JSON text, the letter of an escape such as `\n` can stand before the name. */
function startsWord(text: string, at: number) {
	switch (text.slice(Math.max(at - 2, 0), at)) {
		case String.raw`\n`:
		case String.raw`\r`:
		case String.raw`\t`:
			return true;
		default:
			return !isWord(text.charAt(at - 1));
	}
}

/** A letter has two cases. The text is lowercase. An empty text is the edge of the content. */
function isWord(character: string) {
	return character.toUpperCase() !== character || (character >= '0' && character <= '9');
}
