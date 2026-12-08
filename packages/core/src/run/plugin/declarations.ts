import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { accepts } from '#schema.ts';

/** A server entry is passed to no one. Only its name thus matters. Its fields stay unparsed. */
const ServerEntries = z.record(z.string(), z.looseObject({}));

/** The server names of `.mcp.json` of a Claude plugin: `{ "mcpServers": { ... } }`, or the server map itself. */
export const ClaudeMcpFile = z.union([
	z
		.looseObject({ mcpServers: ServerEntries })
		.transform(({ mcpServers }) => Object.keys(mcpServers)),
	// A file with `mcpServers` that fails the first form is broken, not a server named `mcpServers`.
	ServerEntries.refine(entries => !Object.hasOwn(entries, 'mcpServers')).transform(entries =>
		Object.keys(entries),
	),
]);

/**
 * `mcpServers` of a Claude manifest: servers in addition to those of `.mcp.json`. An entry is the
 * servers inline, or the path of a configuration file or of an MCPB bundle.
 */
const ManifestServers = z.union([
	z.string(),
	ServerEntries,
	z.array(z.union([z.string(), ServerEntries])),
]);

/** The fields of `.claude-plugin/plugin.json` that a run reads; the rest stays unparsed. */
export const ClaudeManifest = z.looseObject({
	name: z.string().min(1),
	mcpServers: ManifestServers.nullish(),
});

/** The start of the `$schema` of every version of Agent Plugins. */
const AGENT_SCHEMAS = 'https://agent-plugins.org/schemas/';

/** The `$schema` of Agent Plugins 1.0.0, the only version that Codex 0.172.0 loads. */
const AGENT_SCHEMA = `${AGENT_SCHEMAS}1.0.0/plugin.schema.json`;

const NAME_CHARACTERS = 'abcdefghijklmnopqrstuvwxyz0123456789.-';
/** The longest `name` of an Agent Plugin that Codex loads. */
const NAME_LIMIT = 64;

/** A text field that Codex refuses as `null` or any other type. */
const AgentText = z.string().exactOptional();

/**
 * `plugin.json` of an Agent Plugin, which declares no component. Codex refuses a manifest that fails
 * it and loads nothing of the plugin. Codex drops an `extensions` or `extensions["com.openai"]` that
 * is no object. That fails the run too. Any other field passes.
 */
export const AgentManifest = z.looseObject({
	$schema: z.literal(AGENT_SCHEMA),
	name: z
		.string()
		.refine(
			isAgentPluginName,
			`\`name\` is no run of at most ${NAME_LIMIT} lowercase letters, digits, dots, or hyphens that starts and ends with a letter or digit and has no \`--\` or \`..\`.`,
		),
	version: AgentText,
	description: AgentText,
	author: z.strictObject({ name: AgentText, email: AgentText, url: AgentText }).exactOptional(),
	homepage: AgentText,
	repository: AgentText,
	license: AgentText,
	keywords: z.array(z.string()).exactOptional(),
	extensions: z.looseObject({ 'com.openai': z.looseObject({}).exactOptional() }).exactOptional(),
});

/** Whether Codex takes `name` as the name of an Agent Plugin. */
function isAgentPluginName(name: string) {
	const edges = [name.at(0), name.at(-1)];
	return (
		name.length <= NAME_LIMIT &&
		name.split('').every(character => NAME_CHARACTERS.includes(character)) &&
		!['--', '..'].some(run => name.includes(run)) &&
		!edges.some(edge => typeof edge === 'undefined' || '.-'.includes(edge))
	);
}

/** The `$schema` of every version of Agent Plugins. */
const AgentSchema = z.looseObject({
	$schema: z.string().startsWith(AGENT_SCHEMAS),
});

/** Whether a root `plugin.json` is the manifest of an Agent Plugin. Codex tells it by its `$schema`. */
export const isAgentManifest = accepts(AgentSchema);

/** The server names of `mcp.json` of an Agent Plugin, the only place that it declares MCP servers. */
export const AgentMcpFile = z
	.looseObject({ mcpServers: ServerEntries })
	.transform(({ mcpServers }) => Object.keys(mcpServers));

/** A server that no file names cannot be faked. A run would thus contact the real one. */
export class UnsupportedMcpError extends AscendoError {
	override readonly name = 'UnsupportedMcpError';
	readonly plugin: string;
	readonly reference: string;

	constructor(plugin: string, reference: string) {
		super(
			`Plugin ${plugin} declares MCP servers in ${reference}, an MCPB bundle or a URL, whose server names Ascendo cannot read.`,
		);
		this.plugin = plugin;
		this.reference = reference;
	}
}

/**
 * The entries of manifest `mcpServers`: the server names that it declares inline and the
 * configuration files that it points to. An MCPB bundle or a URL names its servers only inside
 * the bundle. It thus cannot be faked.
 */
export function manifestServersOf(
	plugin: string,
	declared: z.infer<typeof ManifestServers> | null | undefined,
) {
	const names: string[] = [];
	const files: string[] = [];
	if (declared === null || typeof declared === 'undefined') return { names, files };

	for (const entry of Array.isArray(declared) ? declared : [declared]) {
		if (typeof entry === 'string') {
			if (entry.endsWith('.mcpb') || URL.canParse(entry)) {
				throw new UnsupportedMcpError(plugin, entry);
			}
			files.push(entry);
		} else {
			names.push(...Object.keys(entry));
		}
	}
	return { names, files };
}
