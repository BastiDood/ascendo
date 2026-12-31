import { mkdir, mkdtemp, writeFile } from 'node:fs/promises';
import { basename, join } from 'node:path';

import type { PathMap } from '@ascendo/adapter/locations';
import { Memo } from '@ascendo/adapter/memo';
import { once, settleAll } from '@ascendo/adapter/settle';

import { filesOf, readManifest, transcriptLines } from '#evidence/index.ts';
import { copyTree, ifExists, writeJson } from '#files/index.ts';
import { forEachInPool } from '#pool/index.ts';
import type { StoredEvidence } from '#store/index.ts';

type Sources = readonly Pick<StoredEvidence, 'directory'>[];

/** The Invocation owns the prepared files outside every Judge home. */
export class JudgeTranscripts {
	readonly #prepared;
	readonly #restore: PathMap;

	constructor(directory: string, restore: PathMap) {
		this.#restore = restore;
		const prefix = once(async () => {
			await mkdir(directory, { recursive: true });
			return join(directory, 'session-');
		});
		this.#prepared = new Memo(async (source: string) => {
			const path = await mkdtemp(await prefix());
			await this.#prepare(path, source);
			return path;
		});
	}

	async stage(target: string, sessions: Sources, sharedTurns: number) {
		await forEachInPool(turnsOf(sessions, sharedTurns), async ({ name, directory, shared }) => {
			const turn = join(target, name);
			const { blobs } = filesOf(directory);
			await mkdir(turn, { recursive: true });
			await settleAll([
				shared ? this.#copyPrepared(turn, directory) : this.#prepare(turn, directory),
				// Blobs need no path restoration. Copy them straight from the Store.
				ifExists(async () => {
					await copyTree(blobs, join(turn, basename(blobs)));
				}),
			]);
		});
	}

	async #copyPrepared(target: string, directory: string) {
		const source = await this.#prepared.get(directory);
		await copyTree(source, target);
	}

	async #prepare(target: string, source: string) {
		const { manifest, transcript } = filesOf(source);
		await settleAll([
			this.#writeIndex(target, manifest),
			writeFile(
				join(target, '+transcript.jsonl'),
				transcriptLines(transcript, this.#restore),
			),
		]);
	}

	async #writeIndex(target: string, manifest: string) {
		const { servers: _, ...index } = await readManifest(manifest, this.#restore);
		await writeJson(join(target, '+index.json'), index);
	}
}

/** Only the visible branch determines the width. A shell glob must preserve message order. */
export function* turnsOf(sessions: Sources, sharedTurns: number) {
	const { length: width } = String(sessions.length);
	for (const [index, { directory }] of sessions.entries()) {
		const name = `+turn-${String(index + 1).padStart(width, '0')}`;
		yield { name, directory, shared: index < sharedTurns };
	}
}
