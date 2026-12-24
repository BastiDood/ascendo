import type { SDKSystemMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AgentPlugin, ExcerptId, Invoked } from '@ascendo/core/harness';

type Kind = Invoked['kind'];

/** The names that the `init` message of a session lists. */
export type Listed = Pick<SDKSystemMessage, 'skills' | 'agents' | 'slash_commands'>;

/**
 * Where the name of a skill, an agent, or a command leads: to an excerpt of a loaded plugin, to Claude
 * Code or one of its built-in plugins, or to no known place, which can be any loaded plugin.
 */
type Resolution = ExcerptResolution | OtherResolution;

/** An excerpt of a loaded plugin with its plugin and its name within the plugin. */
interface ExcerptResolution {
	readonly type: 'excerpt';
	readonly plugin: string;
	readonly name: string;
	readonly excerpt: ExcerptId;
}

interface OtherResolution {
	readonly type: 'harness' | 'unknown';
}

/**
 * Resolves the name of a skill or an agent among the names of its kind in this order. A skill and
 * an agent can carry one name. The `Skill` tool and the `Agent` tool look up their names apart.
 *
 * 1. A name that the scope of a loaded plugin lists leads to that excerpt. The scope lists names that
 *    `init` does not, such as the `name` of the front matter of a skill.
 * 2. Any other name that `init` lists leads to Claude Code. The exception is a name that starts with
 *    `<plugin>:` of a loaded plugin. Claude Code can still load an excerpt of that plugin for it.
 * 3. Any other name is unknown. Claude Code falls back from an exact name to a name with the prefix of
 *    the agent and then to any skill whose name ends with `:<name>`. It can therefore load an excerpt
 *    of any loaded plugin.
 */
export function resolverOf(
	listed: Listed | undefined,
	plugins: Iterable<Pick<AgentPlugin, 'name' | 'scope'>>,
) {
	const excerpts = {
		skill: new Map<string, ExcerptResolution>(),
		agent: new Map<string, ExcerptResolution>(),
	} satisfies Record<Kind, Map<string, ExcerptResolution>>;
	const prefixes: string[] = [];
	for (const { name: plugin, scope } of plugins) {
		prefixes.push(`${plugin}:`);
		for (const { path, part, activation } of scope.excerpts) {
			if (typeof activation === 'undefined') continue;

			const { kind, names } = activation;
			for (const name of names) {
				excerpts[kind].set(`${plugin}:${name}`, {
					type: 'excerpt',
					plugin,
					name,
					excerpt: `${plugin}:${part}:${path}`,
				});
			}
		}
	}

	const harness = harnessNames(listed);

	return (kind: Kind, name: string): Resolution => {
		const excerpt = excerpts[kind].get(name);
		if (typeof excerpt !== 'undefined') return excerpt;
		return harness[kind].has(name) && !prefixes.some(prefix => name.startsWith(prefix))
			? { type: 'harness' }
			: { type: 'unknown' };
	};
}

function harnessNames(listed: Listed | undefined): Record<Kind, ReadonlySet<string>> {
	if (typeof listed === 'undefined') {
		return { skill: new Set<string>(), agent: new Set<string>() };
	}

	const { skills, slash_commands: commands, agents } = listed;
	return { skill: namesIn(skills, commands), agent: namesIn(agents) };
}

function namesIn(...lists: readonly (readonly string[] | undefined)[]) {
	return new Set(
		lists
			.flat()
			.values()
			.filter(name => typeof name === 'string'),
	);
}
