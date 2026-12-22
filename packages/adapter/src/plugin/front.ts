import { AscendoError } from '@ascendo/core';
import { parse } from 'yaml';
import { z } from 'zod';

/** A front matter that is valid YAML but no mapping of keys. */
export class FrontMatterMappingError extends AscendoError {
	override readonly name = 'FrontMatterMappingError';

	constructor(options: ErrorOptions) {
		super('The front matter is no mapping.', options);
	}
}

/**
 * The keys of the YAML that a front matter holds between its delimiters. It merges `<<` as `Bun.YAML.parse`
 * of Claude Code does. It throws for YAML that does not parse, for duplicate keys, and for a front
 * matter that is no mapping. An empty front matter has no keys.
 */
export function parseFrontMatter(yaml: string) {
	const document: unknown = parse(yaml, { merge: true, logLevel: 'error' });

	try {
		return FrontMatter.parse(document) ?? {};
	} catch (error) {
		throw new FrontMatterMappingError({ cause: error });
	}
}

/** Whoever reads a key knows its schema. */
const FrontMatter = z.looseObject({}).nullable();

const DELIMITER = '---';

/**
 * Splits a Markdown file as Claude Code does. It first turns every CRLF into LF. The front matter
 * opens with `---` and a run of whitespace with a line break. It closes at the next `---` anywhere.
 * The whitespace after that `---` belongs to it. `front` holds the delimiters and is empty without front matter.
 * `yaml` is the text between the delimiters. Together, `front` and `body` are the whole text so
 * that an edit anywhere changes one of them.
 */
export function splitFrontMatter(text: string) {
	const normalized = text.replaceAll('\r\n', '\n');
	const opening = normalized.startsWith('\uFEFF') ? 1 : 0;
	if (!normalized.startsWith(DELIMITER, opening)) {
		return { front: '', yaml: '', body: normalized };
	}

	const after = opening + DELIMITER.length;
	const newline = normalized.lastIndexOf('\n', whitespaceEnd(normalized, after) - 1);
	const closing = newline === -1 ? -1 : normalized.indexOf(DELIMITER, newline + 1);
	if (closing === -1) return { front: '', yaml: '', body: normalized };

	const end = whitespaceEnd(normalized, closing + DELIMITER.length);
	return {
		front: normalized.slice(0, end),
		yaml: normalized.slice(newline + 1, closing),
		body: normalized.slice(end),
	};
}

/** The end of the run of whitespace at `start` as the `\s` of a regular expression has it. */
function whitespaceEnd(text: string, start: number) {
	let end = start;
	while (end < text.length && text.charAt(end).trim() === '') ++end;
	return end;
}
