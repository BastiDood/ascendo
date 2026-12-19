import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';

/** Like `readFile(path, 'utf8')`: invalid bytes become U+FFFD. A BOM stays. */
const decoder = new TextDecoder('utf-8', { ignoreBOM: true });

/** A manifest or a marketplace entry: any JSON object. */
const PluginManifest = z.record(z.string(), z.json());

/** A plugin that a harness cannot load. A subclass carries the fields of its problem. */
export class PluginSourceError extends AscendoError {
	override readonly name: string = 'PluginSourceError';
	readonly plugin: string;

	constructor(plugin: string, problem: string, options?: ErrorOptions) {
		super(`Plugin ${plugin} ${problem}`, options);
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
	return parsePluginFile(plugin, path, bytes, text => PluginManifest.parse(JSON.parse(text)));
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
export function* stringsIn(value: JsonValue | undefined): Generator<string> {
	if (typeof value !== 'object') {
		if (typeof value === 'string') yield value;
		return;
	}
	if (value === null) return;
	for (const item of Object.values(value)) yield* stringsIn(item);
}
