import type { SDKSystemMessage } from '@anthropic-ai/claude-agent-sdk';
import type { AgentPlugin, UnitId } from '@ascendo/core/adapter';

/** The names that the `init` message of a session lists. */
export type Listed = Pick<SDKSystemMessage, 'skills' | 'agents' | 'slash_commands'>;

/**
 * Where the name of a skill, an agent, or a command leads: to a unit of a loaded plugin, to Claude
 * Code or one of its built-in plugins, or to no known place, which can be any loaded plugin.
 */
type Resolution = UnitResolution | OtherResolution;

interface UnitResolution {
	readonly type: 'unit';
	readonly unit: UnitId;
}

interface OtherResolution {
	readonly type: 'harness' | 'unknown';
}

/**
 * Resolves a name in this order:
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
	const units = new Map<string, UnitId>();
	for (const { name: plugin, scope } of plugins) {
		for (const { anchor, names } of scope.units) {
			for (const name of names) units.set(`${plugin}:${name}`, `${plugin}:${anchor}`);
		}
	}

	const harness = new Set(
		[listed?.skills, listed?.agents, listed?.slash_commands]
			.flat()
			.filter(name => typeof name === 'string'),
	);
	const prefixes = plugins.map(({ name }) => `${name}:`);

	return (name: string): Resolution => {
		const unit = units.get(name);
		if (typeof unit !== 'undefined') return { type: 'unit', unit };
		return harness.has(name) && !prefixes.some(prefix => name.startsWith(prefix))
			? { type: 'harness' }
			: { type: 'unknown' };
	};
}
