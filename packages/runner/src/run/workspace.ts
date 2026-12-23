import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Workspace, WorkspaceChange, WorkspaceView } from '@ascendo/core';
import { workspacePath } from '@ascendo/core/presets';

import type { Start } from './chain.ts';

export function workspaceOf(
	start: Start,
	root: string,
	changes: readonly WorkspaceChange[],
	origin?: string,
) {
	let world = start;
	while (world.kind === 'turn') world = world.origin;
	return {
		root,
		changes,
		initial: new View(world.workspace?.directory),
		start: new View(origin),
		end: new View(root),
	} satisfies Workspace;
}

// One decoded file per boundary. Budget two bytes per UTF-16 code unit.
const MAX_TEXT_LENGTH = 1024 * 1024;
type Text = string | null | undefined;

class View implements WorkspaceView {
	readonly #root: string | undefined;
	#directories?: Map<string, Promise<Dirent[]>>;
	#pending?: Map<string, Promise<Text>>;
	#last?: { path: string; text: Text };

	constructor(root?: string) {
		this.#root = root;
	}

	async exists(path: string) {
		return typeof (await this.#regularFile(path)) === 'string';
	}

	async readText(path: string) {
		if (this.#last?.path === path) return this.#last.text;

		this.#pending ??= new Map<string, Promise<Text>>();
		const existing = this.#pending.get(path);
		if (typeof existing !== 'undefined') return await existing;

		const read = this.#read(path);
		this.#pending.set(path, read);
		try {
			const text = await read;
			if (typeof text !== 'string' || text.length <= MAX_TEXT_LENGTH) {
				this.#last = { path, text };
			}

			return text;
		} finally {
			this.#pending.delete(path);
		}
	}

	async #read(path: string) {
		const location = await this.#regularFile(path);
		if (typeof location === 'undefined') return;

		const content = await readFile(location);
		if (content.includes(0)) return null;

		try {
			return new TextDecoder('utf-8', { fatal: true }).decode(content);
		} catch (error) {
			if (error instanceof TypeError) return null;
			throw error;
		}
	}

	async #regularFile(path: string) {
		const parts = workspacePath(path).split('/');

		if (typeof this.#root === 'undefined') return;

		return await this.#descend(this.#root, parts.values());
	}

	/** Resolve each component by its exact name. Never descend through a link. */
	async #descend(directory: string, parts: ArrayIterator<string>): Promise<string | undefined> {
		const { value: name, done } = parts.next();
		if (done === true) return;

		this.#directories ??= new Map<string, Promise<Dirent[]>>();
		const entries = await this.#directories.getOrInsertComputed(directory, this.#list);
		const entry = entries.find(item => item.name === name);
		if (typeof entry === 'undefined') return;

		const next = join(directory, name);

		if (entry.isDirectory()) return await this.#descend(next, parts);
		if (!entry.isFile()) return;

		const rest = parts.next();
		if (rest.done === true) return next;
	}

	readonly #list = async (directory: string) => {
		try {
			return await readdir(directory, { withFileTypes: true });
		} catch (error) {
			this.#directories?.delete(directory);
			throw error;
		}
	};
}
