import type { Dirent } from 'node:fs';
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';

import type { Workspace, WorkspaceChange, WorkspaceView } from '@ascendo/core';
import { workspacePath } from '@ascendo/core/presets';

import type { Start } from './chain.ts';

export interface WorkspaceRoots {
	origin?: string | undefined;
	root?: string;
}

/** Only a boundary that a check visits needs a view and its directory cache. */
export class SessionWorkspace implements Workspace {
	readonly #start;
	readonly #roots;
	readonly changes;
	#initial?: View;
	#origin?: View;
	#end?: View;

	constructor(start: Start, roots: WorkspaceRoots, changes: readonly WorkspaceChange[]) {
		this.#start = start;
		this.#roots = roots;
		this.changes = changes;
	}

	get root() {
		const { root } = this.#roots;
		if (typeof root === 'undefined') throw new TypeError('The final Workspace is not loaded.');

		return root;
	}

	get initial() {
		if (typeof this.#initial === 'undefined') {
			let world = this.#start;
			while (world.kind === 'turn') world = world.origin;

			this.#initial = new View(world.workspace?.directory);
		}
		return this.#initial;
	}

	get start() {
		this.#origin ??= new View(this.#roots.origin);
		return this.#origin;
	}

	get end() {
		this.#end ??= new View(this.root);
		return this.#end;
	}
}

// One decoded file per boundary. Budget two bytes per UTF-16 code unit.
const MAX_TEXT_LENGTH = 1024 * 1024;
type Text = string | null | undefined;

class View implements WorkspaceView {
	readonly #root: string | undefined;
	readonly #directories = new Map<string, Promise<Dirent[]>>();
	readonly #pending = new Map<string, Promise<Text>>();
	#last?: { path: string; text: Text };

	constructor(root?: string) {
		this.#root = root;
	}

	async exists(path: string) {
		const file = await this.#regularFile(path);
		return typeof file !== 'undefined';
	}

	async readText(path: string) {
		return this.#last?.path === path
			? this.#last.text
			: await this.#pending.getOrInsertComputed(path, this.#readOnce);
	}

	readonly #readOnce = async (path: string) => {
		try {
			const text = await this.#read(path);
			if (typeof text !== 'string' || text.length <= MAX_TEXT_LENGTH) {
				this.#last = { path, text };
			}

			return text;
		} finally {
			this.#pending.delete(path);
		}
	};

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
			this.#directories.delete(directory);
			throw error;
		}
	};
}
