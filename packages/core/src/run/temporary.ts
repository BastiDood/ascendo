import { mkdir, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

export class TemporaryDirectory {
	readonly path: string;

	private constructor(path: string) {
		this.path = path;
	}

	static async create(prefix: string) {
		const path = await mkdtemp(join(tmpdir(), prefix));
		return new TemporaryDirectory(path);
	}

	/** An empty directory at `path`, which replaces whatever an earlier owner left there. */
	static async at(path: string) {
		await rm(path, { recursive: true, force: true });
		await mkdir(path, { recursive: true });
		return new TemporaryDirectory(path);
	}

	async [Symbol.asyncDispose]() {
		await rm(this.path, { recursive: true, force: true });
	}
}
