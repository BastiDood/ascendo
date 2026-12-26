import { Memo } from '@ascendo/adapter/memo';
import { settledValue } from '@ascendo/adapter/settle';

import type { Start } from '#run/chain.ts';
import type { Database } from '#run/database.ts';
import type { Loading } from '#run/grade/session.ts';
import type { Invocation } from '#run/invocation.ts';
import type { Snapshots } from '#run/snapshot.ts';

/** Each Code Grader sees the same handle for a Fake Server. Only Votes need the bytes again. */
export class SessionDatabases implements Disposable {
	readonly #resources = new DisposableStack();
	readonly #servers;
	readonly #snapshots;
	readonly #world;
	readonly #opening = new Memo(this.#open.bind(this));
	readonly handles = new Map<string, Database['handle']>();
	#all?: Promise<void>;

	constructor(servers: Invocation['servers'], snapshots: Snapshots, world: Start['world']) {
		this.#servers = servers;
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
		return this.#opening.get(id);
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
			yield this.#opening.get(server.id);
		}
	}

	async #open(id: string) {
		const digested = this.#servers.get(id);
		if (typeof digested === 'undefined') throw new TypeError(`Unknown Fake Server \`${id}\`.`);

		const bytes = await this.#snapshots.get(id);
		const { handle } = digested.server.database.open(this.#resources, bytes, 'read-only');
		this.handles.set(id, handle);
	}
}
