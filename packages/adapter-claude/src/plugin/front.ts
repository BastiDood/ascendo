import { AscendoError } from '@ascendo/core/adapter';
import { parse } from 'yaml';

/** The front matter keys that shape a skill or a command, read as Claude Code 0.3.337 reads them. */
export interface Attributes {
	/** `name`. It is empty when missing. */
	readonly name: string;
	/** A non-blank `description` or a non-empty `when_to_use`. Without either, Claude Code describes the unit by its body. */
	readonly described: boolean;
	/** A truthy `paths`. The model takes every such value as a path condition. */
	readonly paths: boolean;
	/** A truthy `hooks`. */
	readonly hooks: boolean;
	/** No `disable-model-invocation: true`. Only such a unit can be preloaded. */
	readonly invocable: boolean;
}

/** The front matter keys that shape an agent. Claude Code reads `skills` only for an agent. */
export interface AgentAttributes extends Pick<Attributes, 'name'> {
	/** The skills that the agent preloads. */
	readonly skills: readonly string[];
}

const DELIMITER = '---';
/** The longest `name` that Claude Code keeps. */
const NAME_LIMIT = 256;

/** A key of the wrong shape, or `mapping` for a front matter that is no mapping. */
type Problem =
	| 'mapping'
	| 'name'
	| 'description'
	| 'when_to_use'
	| 'disable-model-invocation'
	| 'skills';

/** A front matter that Claude Code tolerates but reads otherwise than written. */
export class FrontMatterValueError extends AscendoError {
	override readonly name = 'FrontMatterValueError';
	readonly problem: Problem;

	constructor(problem: Problem) {
		super(`${messageOf(problem)}.`);
		this.problem = problem;
	}
}

function messageOf(problem: Problem) {
	switch (problem) {
		case 'mapping':
			return 'The front matter is no mapping';
		case 'name':
			return `\`name\` is no text of at most ${NAME_LIMIT} characters`;
		case 'description':
		case 'when_to_use':
			return `\`${problem}\` is no text`;
		case 'disable-model-invocation':
			return '`disable-model-invocation` is no boolean';
		case 'skills':
			return 'Each entry of `skills` must be one skill name without commas or spaces. Write a list instead: `skills: [triage, label]`';
	}
}

/** The keys of a front matter. Throws for YAML that does not parse, for duplicate keys, and for a front matter that is no mapping. Like Claude Code, it merges `<<`. */
export function frontMatterOf(front: string) {
	const yaml = front.slice(front.indexOf('\n') + 1, front.lastIndexOf(DELIMITER));
	const document: unknown = parse(yaml, { merge: true, logLevel: 'error' });
	if (document === null) return new Map<string, unknown>();
	if (typeof document !== 'object' || Array.isArray(document)) {
		throw new FrontMatterValueError('mapping');
	}
	return new Map<string, unknown>(Object.entries(document));
}

/** The attributes of the front matter of a skill or a command. A `null` value is missing. */
export function attributesOf(table: ReadonlyMap<string, unknown>) {
	const description = table.get('description') ?? '';
	if (typeof description !== 'string') throw new FrontMatterValueError('description');
	const whenToUse = table.get('when_to_use') ?? '';
	if (typeof whenToUse !== 'string') throw new FrontMatterValueError('when_to_use');
	const disabled = table.get('disable-model-invocation') ?? false;
	if (typeof disabled !== 'boolean') throw new FrontMatterValueError('disable-model-invocation');
	return {
		name: nameIn(table),
		described: description.trim() !== '' || whenToUse !== '',
		paths: Boolean(table.get('paths')),
		hooks: Boolean(table.get('hooks')),
		invocable: !disabled,
	} satisfies Attributes;
}

/** The attributes of the front matter of an agent. An entry of `skills` is one name without a comma or a space. */
export function agentAttributesOf(table: ReadonlyMap<string, unknown>) {
	const value = table.get('skills') ?? [];
	const entries: readonly unknown[] = Array.isArray(value) ? value : [value];
	const skills = entries.map(entry => {
		if (
			typeof entry === 'string' &&
			entry !== '' &&
			entry.trim() === entry &&
			!entry.includes(',') &&
			!entry.includes(' ')
		) {
			return entry;
		}
		throw new FrontMatterValueError('skills');
	});
	return { name: nameIn(table), skills } satisfies AgentAttributes;
}

function nameIn(table: ReadonlyMap<string, unknown>) {
	const name = table.get('name') ?? '';
	if (typeof name === 'string' && name.length <= NAME_LIMIT) return name;
	throw new FrontMatterValueError('name');
}
