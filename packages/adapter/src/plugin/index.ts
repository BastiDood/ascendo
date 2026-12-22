import { AscendoError } from '@ascendo/core';
import { z } from 'zod';

/** Like `readFile(path, 'utf8')`: invalid bytes become U+FFFD. A BOM stays. */
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** A manifest or a marketplace entry: any JSON object. */
const PluginManifest = z.record(z.string(), z.unknown());

/** A plugin that a harness cannot load. A subclass carries the fields of its problem. */
export class PluginSourceError extends AscendoError {
	override readonly name: string = 'PluginSourceError';
	readonly plugin: string;

	constructor(plugin: string, problem: string, options?: ErrorOptions) {
		super(`Plugin \`${plugin}\` ${problem}`, options);
		this.plugin = plugin;
	}
}

/** A file of a plugin that does not parse as the harness reads it. The cause says why. */
export class PluginParseError extends PluginSourceError {
	override readonly name = 'PluginParseError';
	readonly path: string;

	constructor(plugin: string, path: string, options: ErrorOptions) {
		super(plugin, `has the file \`${path}\`, which does not parse.`, options);
		this.path = path;
	}
}

/** A manifest of a plugin, which must be a JSON object. */
export function parseManifest(plugin: string, path: string, bytes: Uint8Array) {
	return parsePluginFile(plugin, path, bytes, text => {
		const value: unknown = JSON.parse(text);
		return PluginManifest.parse(value);
	});
}

/** Reads the bytes of a file of a plugin as text. Any error of `parse` fails the plugin. */
export function parsePluginFile<Value>(
	plugin: string,
	path: string,
	bytes: Uint8Array,
	parse: (text: string) => Value,
) {
	const text = decoder.decode(bytes);

	try {
		return parse(text);
	} catch (error) {
		throw new PluginParseError(plugin, path, { cause: error });
	}
}

/** Every text in a JSON value at any depth. */
export function* stringsIn(value: unknown): Generator<string> {
	if (typeof value !== 'object') {
		if (typeof value === 'string') yield value;
		return;
	}
	if (value === null) return;
	for (const item of Object.values(value)) yield* stringsIn(item);
}

/** The start of the `$schema` of every version of Agent Plugins. */
const AGENT_SCHEMAS = 'https://agent-plugins.org/schemas/';

/** The `$schema` of Agent Plugins 1.0.0, the only version that Codex loads. */
export const AGENT_SCHEMA = `${AGENT_SCHEMAS}1.0.0/plugin.schema.json`;

/** The `$schema` of every version of Agent Plugins. */
const AgentSchema = z.looseObject({
	$schema: z.string().startsWith(AGENT_SCHEMAS),
});

/** Whether a root `plugin.json` is the manifest of an Agent Plugin. Codex tells it by its `$schema`. */
export function isAgentManifest(value: unknown) {
	try {
		AgentSchema.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) return false;
		throw error;
	}
	return true;
}

/**
 * A Markdown file is text. The Runner attributes a path mention only to an inert file: any other file can
 * be a script, or data that a script reads. Its bytes therefore do not decide what enters the context.
 */
export function isInert(path: string) {
	return path.endsWith('.md');
}

export { parseFrontMatter, splitFrontMatter } from './front.ts';
export { hooksOf } from './hooks.ts';
export { directoriesOf, layOutPlugin } from './layout.ts';
