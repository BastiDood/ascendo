import { isAgentManifest } from '@ascendo/adapter/plugin';
import type { UnknownRecord } from 'type-fest';
import { z } from 'zod';

import { digestOpen, hashFile } from '#run/digest/index.ts';

import { AGENT_FILE, CLAUDE_FILE, CODEX_FILE } from './files.ts';

/** A manifest whose fields no harness could read is hashed as any other file. */
const Manifest = z.union([z.looseObject({}), z.unknown().transform(() => null)]);

const decoder = new TextDecoder();

/**
 * The hash of a listed file. Only what a manifest declares counts. Its formatting
 * and its descriptive fields do not count. The runs of a plugin that reads its
 * own manifest can thus become stale.
 */
export function hashListed(path: string, content: Uint8Array) {
	if (!isManifest(path)) return hashFile(content);

	const value: unknown = JSON.parse(decoder.decode(content));
	const manifest = Manifest.parse(value);
	if (manifest === null) return hashFile(content);
	// Any other `plugin.json` at the root is a file of the plugin.
	return path !== AGENT_FILE || isAgentManifest(manifest)
		? digestOpen(withoutMetadata(manifest))
		: hashFile(content);
}

function isManifest(path: string) {
	switch (path) {
		case AGENT_FILE:
		case CLAUDE_FILE:
		case CODEX_FILE:
			return true;
		default:
			return false;
	}
}

/**
 * A manifest or a marketplace entry without the fields that no harness passes on to a session.
 * Every other field counts. This includes a field that Ascendo does not know.
 */
export function withoutMetadata({
	version: _version,
	description: _description,
	author: _author,
	homepage: _homepage,
	repository: _repository,
	license: _license,
	keywords: _keywords,
	...declared
}: UnknownRecord) {
	return declared;
}
