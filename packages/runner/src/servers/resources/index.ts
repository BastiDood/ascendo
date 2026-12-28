import { parse as parseQuery, type ParsedUrlQuery } from 'node:querystring';

import type { SearchOutput } from '@1gr14/route0';
import { type ReadResourceContent, type ResourceData, AscendoError } from '@ascendo/core';
import type { ResourceServer } from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import type { Database } from '#database/index.ts';

import type { ResourceCatalog } from './prepare/index.ts';

export { ResourcesModule } from './prepare/index.ts';
export type { ResourceCatalog };

export class FakeResourceError extends AscendoError {
	override readonly name = 'FakeResourceError';
	readonly server: string;
	readonly uri: string;

	constructor(server: string, uri: string, options: ErrorOptions) {
		super(`Resource \`${uri}\` of Fake Server \`${server}\` failed.`, options);
		this.server = server;
		this.uri = uri;
	}
}

/** The reader that a URI selects with its arguments already bound. */
interface SelectedReader {
	/** The MIME type of a content that names none. */
	readonly mimeType?: string | undefined;
	readonly read: (snapshot: Snapshot) => Promise<ResourceData | undefined>;
}

interface Snapshot {
	readonly db: Database['handle'];
}

/** Bind one Session to the shared catalog. A missing result from the selected reader is final. */
export class ServedResources implements ResourceServer {
	readonly resources: ResourceServer['resources'];
	readonly templates: ResourceServer['templates'];
	readonly #id: string;
	readonly #catalog: ResourceCatalog;
	readonly #database: Pick<Database, 'withSnapshot'>;
	readonly #onFailure: (error: FakeResourceError) => void;

	constructor(
		id: string,
		catalog: ResourceCatalog,
		database: Pick<Database, 'withSnapshot'>,
		onFailure: (error: FakeResourceError) => void,
	) {
		this.#id = id;
		this.#catalog = catalog;
		this.#database = database;
		this.#onFailure = onFailure;
		this.resources = catalog.resources;
		this.templates = catalog.templates;
	}

	async read(uri: string) {
		const fixed = this.#catalog.bodies.get(uri);
		if (typeof fixed !== 'undefined') return fixed;

		const selected = resolveReader(this.#catalog, uri);
		if (typeof selected === 'undefined') return;

		let content: ResourceData | undefined;
		try {
			content = await this.#database.withSnapshot(selected.read);
		} catch (error) {
			const failure = new FakeResourceError(this.#id, uri, { cause: error });
			this.#onFailure(failure);
			throw failure;
		}

		if (typeof content === 'undefined') return;

		const body: Writable<ReadResourceContent> = { uri, ...content };
		if (typeof body.mimeType === 'undefined' && typeof selected.mimeType !== 'undefined') {
			body.mimeType = selected.mimeType;
		}
		return body;
	}
}

/** A path claim rules out the raw reader even when every matching template rejects the query. */
function resolveReader(
	{ routes, fallback }: Pick<ResourceCatalog, 'routes' | 'fallback'>,
	uri: string,
): SelectedReader | undefined {
	let raw: SelectedReader | undefined;
	if (typeof fallback !== 'undefined') {
		raw = { read: async snapshot => await fallback(Object.assign(snapshot, { uri })) };
	}
	if (routes.length === 0) return raw;

	const url = URL.parse(uri);
	if (url?.username !== '' || url.password !== '' || url.href.includes('#')) return raw;

	let query: ParsedUrlQuery | undefined;
	for (const { protocol, host, route, mutableDefault, read, listing } of routes) {
		if (url.protocol !== protocol || url.host !== host) continue;

		const { exact, params } = route.getRelation(url);
		if (!exact) continue;

		// Never truncate the query. An undeclared key at the end still invalidates the match.
		query ??= parseQuery(url.search.slice(1), '&', '=', { maxKeys: 0 });
		if (!Object.keys(query).every(key => Object.hasOwn(route.searchParams, key))) continue;

		let search: SearchOutput;
		try {
			search = route.searchSchema.parse(query);
		} catch {
			continue;
		}

		// Route0 reuses default Date instances across calls.
		const own = mutableDefault ? structuredClone(search) : search;
		return {
			mimeType: listing.mimeType,
			// A spread would read `db` and copy the database.
			read: async snapshot => await read(Object.assign(snapshot, { params, search: own })),
		};
	}

	if (typeof query === 'undefined') return raw;
}
