import type { InstalledSkill } from './plugins/index.ts';

/**
 * Each skill that the prompt mentions. Codex injects such a skill into the session without a path.
 * Codex resolves a mention by the qualified name `<plugin>:<name>` that the scope lists for a skill.
 * It resolves a linked mention by its path instead. A linked mention therefore observes every one of
 * the `plugins` whole.
 */
export function mentionedSkills(
	prompt: string,
	skills: readonly InstalledSkill[],
	plugins: readonly string[],
) {
	const byName = new Map(
		skills.values().map(({ skill }) => [`${skill.plugin}:${skill.name}`, skill]),
	);
	const { names, linked } = mentionsIn(prompt);
	return {
		skills: names
			.values()
			.map(name => byName.get(name))
			.filter(skill => typeof skill !== 'undefined')
			.toArray(),
		whole: linked ? plugins : [],
	};
}

/**
 * The name of each plain mention `$name` of the prompt and whether the prompt has a linked mention
 * `[$name](path)`. This reads the prompt as `extract_tool_mentions` of Codex
 * (`codex-rs/skills`) does.
 */
function mentionsIn(prompt: string) {
	const names: string[] = [];
	let linked = false;
	let index = 0;
	while (index < prompt.length) {
		const link = prompt.charAt(index) === '[' ? linkEnd(prompt, index) : index;
		if (link > index) {
			linked = true;
			index = link;
			continue;
		}

		const end = prompt.charAt(index) === '$' ? nameEnd(prompt, index + 1) : index;
		if (end > index + 1) {
			names.push(prompt.slice(index + 1, end));
			index = end;
			continue;
		}
		++index;
	}
	return { names, linked };
}

/**
 * The end of the linked mention that starts at `start`. Like `parse_linked_tool_mention` of Codex, it
 * reads `[`, `$`, a name, `]`, ASCII whitespace, and a path in parentheses that is not blank. It is
 * `start` when no linked mention starts there.
 */
function linkEnd(text: string, start: number) {
	if (text.charAt(start + 1) !== '$') return start;

	const name = nameEnd(text, start + 2);
	if (name === start + 2 || text.charAt(name) !== ']') return start;

	let open = name + 1;
	while (isLinkGap(text.charAt(open))) ++open;

	if (text.charAt(open) !== '(') return start;

	const close = text.indexOf(')', open + 1);
	return close === -1 || text.slice(open + 1, close).trim() === '' ? start : close + 1;
}

/** The end of the name that starts at `start`. It is `start` when no name starts there. */
function nameEnd(text: string, start: number) {
	let end = start;
	while (isNameChar(text.charAt(end))) ++end;
	return end;
}

/** A character of a mention name as `is_mention_name_char` of Codex reads it. */
function isNameChar(char: string) {
	return (
		(char >= 'a' && char <= 'z') ||
		(char >= 'A' && char <= 'Z') ||
		(char >= '0' && char <= '9') ||
		isNamePunctuation(char)
	);
}

function isNamePunctuation(char: string) {
	switch (char) {
		case '_':
		case '-':
		case ':':
			return true;
		default:
			return false;
	}
}

/** The ASCII whitespace that Codex skips between `]` and `(` of a linked mention. */
function isLinkGap(char: string) {
	switch (char) {
		case ' ':
		case '\t':
		case '\n':
		case '\f':
		case '\r':
			return true;
		default:
			return false;
	}
}
