import type { SessionIndex } from '#run/conversation/grade/trace/index.ts';

import { SESSION_SCHEMA, STEP_SCHEMA } from './schema.ts';

export const REFERENCE = [
	'# Session Index',
	'```json',
	SESSION_SCHEMA,
	'```',
	'',
	'# Transcript Step',
	'```json',
	STEP_SCHEMA,
	'```',
	'',
].join('\n');

/** Front matter readers can close at any triple dash. Line readers also split on Unicode separators. */
export function renderSession({ session, main, agents, gaps }: SessionIndex) {
	const index = JSON.stringify({ session, main, agents, gaps })
		.replaceAll('---', String.raw`\u002d\u002d\u002d`)
		.replaceAll('\u0085', String.raw`\u0085`)
		.replaceAll('\u2028', String.raw`\u2028`)
		.replaceAll('\u2029', String.raw`\u2029`);
	return `---\n${index}\n---\n\n${REFERENCE}`;
}
