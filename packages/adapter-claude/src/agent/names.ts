import type { SDKSystemMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AgentPlugin, Invoked, UnitId } from '@ascendo/core/adapter';

type Kind = Invoked['kind'];

/** The names that the `init` message of a session lists. */
export type Listed = Pick<SDKSystemMessage, 'skills' | 'agents' | 'slash_commands'>;

/**
 * Where the name of a skill, an agent, or a command leads: to a unit of a loaded plugin, to Claude
 * Code or one of its built-in plugins, or to no known place, which can be any loaded plugin.
 */
type Resolution = UnitResolution | OtherResolution;

/** A unit of a loaded plugin with its plugin and its name within the plugin. */
interface UnitResolution {
	readonly type: 'unit';
	readonly plugin: string;
	readonly name: string;
	readonly unit: UnitId;
}

interface OtherResolution {
	readonly type: 'harness' | 'unknown';
}

/**
 * Resolves the name of a skill or an agent among the names of its kind in this order. A skill and
 * an agent can carry one name. The `Skill` tool and the `Agent` tool look up their names apart.
 *
 * 1. A name that the scope of a loaded plugin lists leads to that unit. The scope lists names that
 *    `init` does not, such as the `name` of the front matter of a skill.
 * 2. Any other name that `init` lists leads to Claude Code, unless it starts with `<plugin>:` of a
 *    loaded plugin. A scope drops a name that two of its units share. Claude Code still loads one.
 * 3. Any other name is unknown. Claude Code falls back from an exact name to a name with the prefix of
 *    the agent and then to any skill whose name ends with `:<name>`. It can therefore load a unit of
 *    any loaded plugin.
 */
export function resolverOf(
	plugins: readonly Pick<AgentPlugin, 'name' | 'scope'>[],
	listed: Listed | undefined,
) {
	const units = {
		skill: new Map<string, UnitResolution>(),
		agent: new Map<string, UnitResolution>(),
	} satisfies Record<Kind, Map<string, UnitResolution>>;
	for (const { name: plugin, scope } of plugins) {
		for (const { anchor, kind, names } of scope.units) {
			if (kind === 'doc') continue;
			for (const name of names) {
				units[kind].set(`${plugin}:${name}`, {
					type: 'unit',
					plugin,
					name,
					unit: `${plugin}:${anchor}`,
				});
			}
		}
	}

	const harness = {
		skill: namesIn(listed?.skills, listed?.slash_commands),
		agent: namesIn(listed?.agents),
	} satisfies Record<Kind, ReadonlySet<string>>;
	const prefixes = plugins.map(({ name }) => `${name}:`);

	return (kind: Kind, name: string): Resolution => {
		const unit = units[kind].get(name);
		if (typeof unit !== 'undefined') return unit;
		return harness[kind].has(name) && !prefixes.some(prefix => name.startsWith(prefix))
			? { type: 'harness' }
			: { type: 'unknown' };
	};
}

function namesIn(...lists: readonly (readonly string[] | undefined)[]) {
	return new Set(lists.flat().filter(name => typeof name === 'string'));
}
