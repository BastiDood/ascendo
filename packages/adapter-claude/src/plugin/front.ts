import { AscendoError } from '@ascendo/core';
import { z } from 'zod';

/** The front matter keys that shape a skill or a command, read as Claude Code reads them. */
export interface Attributes {
	/** `name`. It is empty when missing. */
	readonly name: string;
	/** A non-blank `description` or a non-empty `when_to_use`. Without either, Claude Code describes the skill or the command by its body. */
	readonly described: boolean;
	/** A truthy `paths`. The scope takes every such value as a path condition. */
	readonly paths: boolean;
	/** A truthy `hooks`. */
	readonly hooks: boolean;
	/** No `disable-model-invocation: true`. Only such a skill or command can be preloaded. */
	readonly invocable: boolean;
}

/** The front matter keys that shape an agent. Claude Code reads `skills` only for an agent. */
export interface AgentAttributes extends Pick<Attributes, 'name'> {
	/** The skills that the agent preloads. */
	readonly skills: readonly string[];
}

/** The longest `name` that Claude Code keeps. */
const NAME_LIMIT = 256;

/** A key of the wrong shape. */
const Problem = z.enum([
	'name',
	'description',
	'when_to_use',
	'disable-model-invocation',
	'skills',
]);
type Problem = z.infer<typeof Problem>;

/** A front matter that Claude Code tolerates but reads otherwise than written. */
export class FrontMatterValueError extends AscendoError {
	override readonly name = 'FrontMatterValueError';
	readonly problem: Problem;

	constructor(problem: Problem, options: ErrorOptions) {
		super(`${messageOf(problem)}.`, options);
		this.problem = problem;
	}
}

function messageOf(problem: Problem) {
	switch (problem) {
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

const Name = z.string().max(NAME_LIMIT).nullish();

/** A `null` value is missing. Claude Code reads `paths` and `hooks` of any shape. */
const PromptFront = z.looseObject({
	description: z.string().nullish(),
	when_to_use: z.string().nullish(),
	'disable-model-invocation': z.boolean().nullish(),
	name: Name,
	paths: z.unknown().optional(),
	hooks: z.unknown().optional(),
});

/** The attributes of the front matter of a skill or a command. */
export function attributesOf(front: unknown) {
	const {
		name,
		description,
		when_to_use: whenToUse,
		'disable-model-invocation': disabled,
		paths,
		hooks,
	} = parseKeys(PromptFront, front);
	return {
		name: name ?? '',
		described: (description ?? '').trim() !== '' || (whenToUse ?? '') !== '',
		paths: Boolean(paths),
		hooks: Boolean(hooks),
		invocable: disabled !== true,
	} satisfies Attributes;
}

/** One name without a comma or a space. */
const SkillName = z.string().transform((name, { issues }) => {
	if (name !== '' && name.trim() === name && !name.includes(',') && !name.includes(' ')) {
		return name;
	}

	issues.push({ code: 'custom', input: name, message: 'Expected one skill name.' });
	return z.NEVER;
});

const AgentFront = z.looseObject({
	skills: z.union([SkillName, z.array(SkillName)]).nullish(),
	name: Name,
});

/** The attributes of the front matter of an agent. */
export function agentAttributesOf(front: unknown) {
	const { name, skills } = parseKeys(AgentFront, front);
	return {
		name: name ?? '',
		skills: typeof skills === 'string' ? [skills] : (skills ?? []),
	} satisfies AgentAttributes;
}

function parseKeys<Keys>(schema: z.ZodType<Keys>, front: unknown) {
	try {
		return schema.parse(front);
	} catch (error) {
		throw error instanceof z.ZodError
			? new FrontMatterValueError(Problem.parse(error.issues[0]?.path[0]), { cause: error })
			: error;
	}
}
