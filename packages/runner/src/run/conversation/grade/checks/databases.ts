import type { Database } from '#database/index.ts';
import type { Server } from '#servers/index.ts';
import { openStoredDatabase } from '#snapshots/index.ts';
import type { Case } from '#suite/discover/index.ts';

class UnknownGraderDatabaseError extends TypeError {
	override readonly name = 'UnknownGraderDatabaseError';
	readonly server: string;

	constructor(server: string) {
		super(`Unknown Fake Server \`${server}\`.`);
		this.server = server;
	}
}

/** Each Code Grader sees the same handle for a Fake Server. */
export class SessionDatabases implements Disposable {
	readonly #resources = new DisposableStack();
	readonly #directory;
	readonly #world;
	#handles: ReadonlyMap<string, Database['handle']> = new Map<string, Database['handle']>();

	/** `directory` holds the databases that the Session left. */
	constructor(directory: string, world: Case['world']) {
		this.#directory = directory;
		this.#world = world;
	}

	[Symbol.dispose]() {
		this.#resources.dispose();
	}

	/** Those that a check asked for in the order of the Server Set. */
	get handles() {
		return this.#handles;
	}

	/** Without an ID, open the full Server Set. */
	load(id?: string) {
		const handles = new Map<string, Database['handle']>();
		for (const { server } of this.#world) {
			if (this.#handles.has(server.id)) {
				handles.set(server.id, this.#handles.get(server.id));
			} else if (typeof id === 'undefined' || server.id === id) {
				handles.set(server.id, this.#open(server));
			}
		}

		if (typeof id !== 'undefined' && !handles.has(id)) {
			throw new UnknownGraderDatabaseError(id);
		}

		this.#handles = handles;
	}

	#open({ id, database }: Pick<Server, 'id' | 'database'>) {
		const client = this.#resources.use(openStoredDatabase(this.#directory, id));
		return database.handleOf(client);
	}
}
