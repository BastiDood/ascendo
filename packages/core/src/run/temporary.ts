import { mkdtemp, rm } from 'node:fs/promises';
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

	async [Symbol.asyncDispose]() {
		await rm(this.path, { recursive: true, force: true });
	}
}
