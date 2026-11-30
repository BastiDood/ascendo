import { z } from 'zod';

import { AscendoError } from '#errors.ts';

/** A server entry is passed to no one, so only its name matters; its fields stay unparsed. */
const ServerEntries = z.record(z.string(), z.looseObject({}));

/** The server names of `.mcp.json` of a Claude plugin: `{ "mcpServers": { … } }`, or the server map itself. */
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

/** `plugin.json` of an Agent Plugin, which declares no component. */
export const AgentManifest = z.looseObject({ name: z.string().min(1) });

/** The `$schema` of every version of Agent Plugins, by which Codex tells its manifest from another `plugin.json`. */
export const AgentSchema = z.looseObject({
	$schema: z.string().startsWith('https://agent-plugins.org/schemas/'),
});

/** The server names of `mcp.json` of an Agent Plugin, the only place that it declares MCP servers. */
export const AgentMcpFile = z
	.looseObject({ mcpServers: ServerEntries })
	.transform(({ mcpServers }) => Object.keys(mcpServers));

/** A server that no file names cannot be faked, so a run would contact the real one. */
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
 * The entries of manifest `mcpServers`: the server names that it declares inline, and the
 * configuration files that it points to. An MCPB bundle or a URL names its servers only inside
 * the bundle, so it cannot be faked.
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
