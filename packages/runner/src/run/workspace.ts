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

class View implements WorkspaceView {
	readonly #root: string | undefined;
	constructor(root?: string) {
		this.#root = root;
	}
	async exists(path: string) {
		return typeof (await regularFile(this.#root, path)) === 'string';
	}
	async readText(path: string) {
		const location = await regularFile(this.#root, path);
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
}

/** Resolve each component by its exact name. Never descend through a link. */
async function regularFile(root: string | undefined, path: string) {
	const parts = workspacePath(path).split('/');

	if (typeof root === 'undefined') return;

	return await descend(root, parts.values());
}

async function descend(directory: string, parts: ArrayIterator<string>) {
	const { value: name, done } = parts.next();
	if (done === true) return;

	const entries = await readdir(directory, { withFileTypes: true });
	const entry = entries.find(item => item.name === name);
	if (typeof entry === 'undefined') return;

	const next = join(directory, name);

	if (entry.isDirectory()) return await descend(next, parts);
	if (!entry.isFile()) return;

	const rest = parts.next();
	if (rest.done === true) return next;
}
