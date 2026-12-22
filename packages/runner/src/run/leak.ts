import { hostname, userInfo } from 'node:os';

import { replacingLocations, type Locations, type Machine } from './paths/index.ts';

/** The names that identify this machine or its user. */
export function machineNames() {
	const { username } = userInfo();
	return personalNames([username, hostname()]);
}

/** An empty name would match everywhere. */
export function personalNames(names: Iterable<string>) {
	const personal = new Set<string>();
	for (const name of names) if (name !== '') personal.add(name.toLowerCase());
	return personal;
}

const OPEN = '{{ascendo:';
const PLACEHOLDER = `${OPEN}name}}`;
/** A placeholder can hold the name of a plugin. */
const LONGEST_PLACEHOLDER = 128;

/** Whether the text holds one of the names as a word of its own in any letter case. */
export function namesMachine(text: string, names: ReadonlySet<string>) {
	const [first] = occurrences(text, names);
	return typeof first !== 'undefined';
}

/**
 * Text that a team can share beside the evidence. A path can contain the name of the user. The
 * locations thus go first. A reader gets them back. No reader needs a name back.
 */
export function withoutMachine(
	text: string,
	locations: Locations,
	machine: Machine,
	names: ReadonlySet<string>,
) {
	return withoutNames(replacingLocations(locations, machine)(text), names);
}

function withoutNames(text: string, names: ReadonlySet<string>) {
	let result = '';
	let done = 0;
	const found = occurrences(text, names)
		.toArray()
		.sort(({ at: a, length: x }, { at: b, length: y }) => (a === b ? y - x : a - b));
	for (const { at, length } of found) {
		if (at < done) continue;
		result += text.slice(done, at) + PLACEHOLDER;
		done = at + length;
	}
	return result + text.slice(done);
}

function* occurrences(text: string, names: ReadonlySet<string>) {
	const own = foldCase(text);
	for (const name of names) {
		for (let at = own.indexOf(name); at !== -1; at = own.indexOf(name, at + 1)) {
			if (
				startsWord(own, at) &&
				!isWord(own.charAt(at + name.length)) &&
				!insidePlaceholder(own, at)
			) {
				yield { at, length: name.length };
			}
		}
	}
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
