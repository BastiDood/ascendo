import { readFile } from 'node:fs/promises';
import { join } from 'node:path';

import { readLines } from '@ascendo/adapter/lines';
import type { PathMap } from '@ascendo/adapter/locations';
import type { BlobPart, OutputPart, Step, ToolStep } from '@ascendo/core';
import type { Writable } from 'type-fest';
import { z } from 'zod';

import { SessionDescription } from '#session/index.ts';

import { StoredAgent, StoredGap, StoredStep } from './schema.ts';

export { filesOf, type EvidenceFiles } from './files.ts';
export { AGENT_ORDER, STEP_ORDER } from './schema.ts';
export { StoredAgent, StoredGap, StoredStep };

export type SessionManifest = z.infer<typeof Manifest>;
const Manifest = z.strictObject({
	session: SessionDescription,
	main: z.string().exactOptional(),
	servers: z.array(z.string()),
	agents: z.array(StoredAgent),
	gaps: z.array(StoredGap),
});

export async function readManifest(file: string, restore: PathMap) {
	try {
		const raw = await readFile(file, 'utf8');
		const text = restore(raw);
		return Manifest.parse(JSON.parse(text));
	} catch (error) {
		throw new TypeError(`Invalid session evidence \`${file}\`.`, { cause: error });
	}
}

/** The Transcript as a Judge gets it. No step stays in memory. */
export async function* transcriptLines(file: string, restore: PathMap) {
	for await (const step of storedSteps(file, restore)) yield `${JSON.stringify(step)}\n`;
}

/** The Transcript as Code Graders get it with absolute blob paths. */
export async function readTranscript(directory: string, file: string, restore: PathMap) {
	const steps: Step[] = [];
	for await (const step of storedSteps(file, restore)) steps.push(locateBlobs(directory, step));
	return steps;
}

async function* storedSteps(file: string, restore: PathMap) {
	try {
		for await (const line of readLines(file)) yield StoredStep.parse(JSON.parse(restore(line)));
	} catch (error) {
		throw new TypeError(`Invalid session evidence \`${file}\`.`, { cause: error });
	}
}

/** The Store can move. It thus keeps each path relative to the entry. */
export function locateBlobs(directory: string, step: Step): Step {
	switch (step.type) {
		case 'attachment':
			return step.file.type === 'blob'
				? { ...step, file: locate(directory, step.file) }
				: step;
		case 'tool': {
			const { output = [], shown = [] } = step;
			if (!hasBlob(output) && !hasBlob(shown)) return step;

			const located: Writable<ToolStep> = { ...step };
			if (output.length > 0) located.output = locateParts(directory, output);
			if (shown.length > 0) located.shown = locateParts(directory, shown);
			return located;
		}
		case 'message':
		case 'thinking':
		case 'compaction':
			return step;
	}
}

function hasBlob(parts: readonly OutputPart[]) {
	return parts.some(({ type }) => type === 'blob');
}

function locateParts(directory: string, parts: readonly OutputPart[]) {
	return parts.map(part => (part.type === 'blob' ? locate(directory, part) : part));
}

function locate(directory: string, part: BlobPart) {
	return { ...part, path: join(directory, part.path) } satisfies BlobPart;
}
