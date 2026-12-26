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

/** Reuse decoded steps for Votes when a Code Grader already needs the Transcript.
 * A Vote alone streams validated lines. Only Code Graders receive absolute blob paths.
 */
export class SessionTranscript {
	readonly #directory;
	readonly #file;
	readonly #restore;
	readonly #votes;
	#steps?: Promise<Step[]>;
	readonly #originals = new Map<Step, Step>();

	constructor(directory: string, file: string, restore: PathMap, votes: boolean) {
		this.#votes = votes;
		this.#directory = directory;
		this.#file = file;
		this.#restore = restore;
	}

	async *lines(shared: boolean) {
		if (!shared) {
			for await (const step of this.#storedSteps()) yield `${JSON.stringify(step)}\n`;
			return;
		}

		const steps = await this.read();
		for (const step of steps) {
			yield `${JSON.stringify(this.#originals.get(step) ?? step)}\n`;
		}
	}

	async read() {
		this.#steps ??= this.#readSteps();
		return await this.#steps;
	}

	async #readSteps() {
		const steps: Step[] = [];
		for await (const stored of this.#storedSteps()) {
			const step = locateBlobs(this.#directory, stored);
			if (this.#votes && stored !== step) {
				this.#originals.set(step, stored);
			}
			steps.push(step);
		}
		return steps;
	}

	async *#storedSteps() {
		try {
			for await (const line of readLines(this.#file)) {
				yield StoredStep.parse(JSON.parse(this.#restore(line)));
			}
		} catch (error) {
			throw new TypeError(`Invalid session evidence \`${this.#file}\`.`, { cause: error });
		}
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
