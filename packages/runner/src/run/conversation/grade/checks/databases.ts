import { Memo } from '@ascendo/adapter/memo';
import { settledValue } from '@ascendo/adapter/settle';

import type { Database } from '#database/index.ts';
import type { Loading } from '#run/conversation/grade/session.ts';
import type { Server } from '#servers/index.ts';
import type { Snapshots } from '#snapshots/index.ts';
import type { Start } from '#suite/keys.ts';

/** Each Code Grader sees the same handle for a Fake Server. Only Votes need the bytes again. */
export class SessionDatabases implements Disposable {
	readonly #resources = new DisposableStack();
	readonly #snapshots;
	readonly #world;
	readonly #opening = new Memo(this.#open.bind(this));
	readonly handles = new Map<string, Database['handle']>();
	#all?: Promise<void>;

	constructor(snapshots: Snapshots, world: Start['world']) {
		this.#snapshots = snapshots;
		this.#world = world;
	}

	[Symbol.dispose]() {
		this.#resources.dispose();
	}

	/** Without an ID, open the full Server Set in declaration order. */
	load(id?: string): Loading {
		if (typeof id === 'undefined') return this.#loadAll();
		if (this.handles.has(id)) return;

		const start = this.#world.find(({ server }) => server.id === id);
		if (typeof start === 'undefined') throw new TypeError(`Unknown Fake Server \`${id}\`.`);
		return this.#opening.get(start.server);
	}

	#loadAll(): Loading {
		const [first] = this.#world;
		if (typeof first === 'undefined') return;
		if (this.#world.length === 1) return this.load(first.server.id);

		this.#all ??= this.#openAll();
		return this.#all;
	}

	async #openAll() {
		const opened = await Promise.allSettled(this.#remaining());
		for (const result of opened) settledValue(result);

		// Keep the ordered prefix. Move the remaining handles to the end in Server Set order.
		const ids = this.handles.keys();
		let ordered = true;
		for (const { server } of this.#world) {
			if (ordered) {
				const { value } = ids.next();
				if (value === server.id) continue;
				ordered = false;
			}

			const handle = this.handles.get(server.id);
			this.handles.delete(server.id);
			this.handles.set(server.id, handle);
		}
	}

	*#remaining() {
		for (const { server } of this.#world) {
			if (this.handles.has(server.id)) continue;
			yield this.#opening.get(server);
		}
	}

	async #open({ id, database }: Server) {
		const bytes = await this.#snapshots.get(id);
		const { handle } = database.open(this.#resources, bytes, 'read-only');
		this.handles.set(id, handle);
	}
}
