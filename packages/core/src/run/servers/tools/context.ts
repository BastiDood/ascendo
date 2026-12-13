import { pathToFileURL } from 'node:url';

import type { Except, JsonValue } from 'type-fest';

import { CONTENT_TAG, ERROR_TAG, STRUCTURED_TAG } from '#contract/tags.ts';
import type { FileBlock, LinkBlock, Structured, ToolError } from '#contract/tool.ts';

export function error(message: string) {
	return { [ERROR_TAG]: message } satisfies ToolError;
}

export function structured(value: JsonValue) {
	return { [STRUCTURED_TAG]: value } satisfies Structured;
}

export function link(block: Except<LinkBlock, typeof CONTENT_TAG | 'type'>) {
	return { ...block, [CONTENT_TAG]: true, type: 'resource_link' } satisfies LinkBlock;
}

/** The fake server reads the file when it answers, so that tool handlers stay synchronous. */
export function file(specifier: string) {
	return { [CONTENT_TAG]: true, type: 'file', url: toFileUrl(specifier) } satisfies FileBlock;
}

function toFileUrl(specifier: string) {
	if (specifier.startsWith('file:')) return specifier;

	const { href } = pathToFileURL(specifier);
	return href;
}
