import { posix } from 'node:path';

import { AscendoError, directoryOf, parseFrontMatter } from '@ascendo/core/adapter';

// The skill rules of Codex 0.172.0: `codex-rs/skills/src/parser.rs` and the loader of `codex-rs/ext/skills`.

export const SKILL = 'SKILL.md';

const DELIMITER = '---';
/** The longest `name` in characters that Codex keeps. */
const NAME_LIMIT = 64;

/**
 * A key that Codex rejects or reads otherwise than written. `missing` is a `SKILL.md` without front
 * matter. `encoding` is a `SKILL.md` that is no UTF-8.
 */
type Problem = 'missing' | 'encoding' | 'name' | 'description' | 'metadata';

/** A `SKILL.md` or its front matter that Codex rejects or reads otherwise than written. */
export class SkillFrontMatterError extends AscendoError {
	override readonly name = 'SkillFrontMatterError';
	readonly problem: Problem;

	constructor(problem: Problem) {
		super(`${messageOf(problem)}.`);
		this.problem = problem;
	}
}

function messageOf(problem: Problem) {
	switch (problem) {
		case 'missing':
			return `The file has no front matter between a first line \`${DELIMITER}\` and a later line \`${DELIMITER}\``;
		case 'encoding':
			return 'The file is no UTF-8';
		case 'name':
			return `\`name\` is no text of at most ${NAME_LIMIT} characters`;
		case 'description':
			return '`description` is no text with a character other than whitespace';
		case 'metadata':
			return '`metadata` is no mapping whose `short-description` is text';
	}
}

/** The directory of each `SKILL.md` below the plugin root, which is a skill directory. */
export function* skillDirectoriesOf(paths: Iterable<string>) {
	for (const path of paths) {
		if (path.endsWith(`/${SKILL}`)) yield directoryOf(path);
	}
}

/**
 * A skill of the `SKILL.md` text in `directory`, as Codex lists it. Its name is the `name` of its front
 * matter. A missing or blank `name` gives the name of `directory`. `end` is the end of its front matter.
 * Throws for a front matter that Codex rejects or reads otherwise: one that is missing, is no YAML
 * mapping, has no `description`, has a `name` that is too long, or has a `metadata` of another shape.
 * Codex retries YAML that does not parse with some values quoted. Such YAML throws here so that its
 * author quotes them. The parse merges `<<`, which Codex reads as a plain key.
 */
export function skillOf(text: string, directory: string) {
	const front = frontMatterOf(text);
	if (typeof front === 'undefined') throw new SkillFrontMatterError('missing');

	const table = parseFrontMatter(front.yaml);
	const description = sanitizedText(table, 'description');
	if (description === '') throw new SkillFrontMatterError('description');

	// Codex also rejects a `metadata` of `~` or `null` but takes an empty one. Both parse as `null`.
	const metadata = table.get('metadata') ?? {};
	if (typeof metadata !== 'object' || Array.isArray(metadata)) {
		throw new SkillFrontMatterError('metadata');
	}
	if ('short-description' in metadata) {
		const short = metadata['short-description'] ?? '';
		if (typeof short !== 'string') throw new SkillFrontMatterError('metadata');
	}

	const own = sanitizedText(table, 'name');
	const name = own === '' ? sanitizeLine(posix.basename(directory)) : own;
	// oxlint-disable-next-line typescript/no-misused-spread -- Codex counts code points
	if ([...name].length > NAME_LIMIT) throw new SkillFrontMatterError('name');
	return { name, end: front.end };
}

/** A text value of the front matter with its whitespace sanitized. It is empty when missing or `null`. */
function sanitizedText(table: ReadonlyMap<string, unknown>, key: 'name' | 'description') {
	const value = table.get(key) ?? '';
	if (typeof value !== 'string') throw new SkillFrontMatterError(key);
	return sanitizeLine(value);
}

/**
 * The front matter as Codex finds it. Its first line trims to `---`. The next line that trims to `---`
 * closes it. One without lines counts as missing. Offsets count in the text with every CRLF as LF,
 * as `splitFrontMatter` turns it. `end` is the end of the closing line.
 */
function frontMatterOf(text: string) {
	const normalized = text.replaceAll('\r\n', '\n');
	const lines = linesOf(normalized);
	const opening = lines.next();
	if (opening.done === true || sanitizeLine(opening.value.line) !== DELIMITER) return;

	const start = opening.value.end + 1;
	// Sanitizing turns inner whitespace into a space. Only a line that trims to `---` matches.
	const closing = lines.find(({ line }) => sanitizeLine(line) === DELIMITER);
	if (typeof closing === 'undefined' || closing.start === start) return;
	return { yaml: normalized.slice(start, closing.start - 1), end: closing.end };
}

/** Each line of `text` with the offsets of its start and of its end before its `\n`, as `str::lines` splits it. */
function* linesOf(text: string) {
	let start = 0;
	while (true) {
		const newline = text.indexOf('\n', start);
		const end = newline === -1 ? text.length : newline;
		yield { line: text.slice(start, end), start, end };
		if (newline === -1) return;
		start = newline + 1;
	}
}

/**
 * Each run of whitespace as one space, as `sanitize_single_line` has it. Leading and trailing
 * whitespace goes. Whitespace is that of Rust's `char::is_whitespace`: JavaScript `trim` also strips
 * the BOM but keeps U+0085.
 */
function sanitizeLine(text: string) {
	let sanitized = '';
	let separated = false;
	for (const char of text) {
		if (char === '\u0085' || (char !== '\uFEFF' && char.trim() === '')) {
			separated = sanitized !== '';
		} else {
			sanitized += separated ? ` ${char}` : char;
			separated = false;
		}
	}
	return sanitized;
}
