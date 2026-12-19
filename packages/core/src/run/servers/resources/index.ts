import { parse as parseQuery, type ParsedUrlQuery } from 'node:querystring';

import type { Writable } from 'type-fest';

import type { ResourceServer } from '#adapter/resources.ts';
import type { ReadResourceContent, ResourceData } from '#contract/resources.ts';
import { AscendoError } from '#errors.ts';
import type { Database } from '#run/database.ts';

import type { ResourceCatalog } from './prepare/index.ts';

export { ResourcesModule, type ResourceCatalog } from './prepare/index.ts';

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
			content = await this.#database.withSnapshot(async snapshot => {
				if (typeof selected === 'function') {
					return await selected(Object.assign(snapshot, { uri }));
				}

				const { read, params, search } = selected;
				return await read(Object.assign(snapshot, { params, search }));
			});
		} catch (error) {
			const failure = new FakeResourceError(this.#id, uri, { cause: error });
			this.#onFailure(failure);
			throw failure;
		}

		if (typeof content === 'undefined') return;

		const body: Writable<ReadResourceContent> = { uri, ...content };
		if (
			typeof body.mimeType === 'undefined' &&
			typeof selected !== 'function' &&
			typeof selected.mimeType !== 'undefined'
		) {
			body.mimeType = selected.mimeType;
		}
		return body;
	}
}

/** A path claim rules out the raw reader even when every matching template rejects the query. */
function resolveReader({ routes, fallback }: ResourceCatalog, uri: string) {
	if (routes.length === 0) return fallback;

	const url = URL.parse(uri);
	if (url?.username !== '' || url.password !== '' || url.href.includes('#')) return fallback;

	let query: ParsedUrlQuery | undefined;
	for (const { protocol, host, route, mutableDefault, read, listing } of routes) {
		if (url.protocol !== protocol || url.host !== host) continue;

		const { exact, params } = route.getRelation(url);
		if (!exact) continue;

		// Never truncate the query. An undeclared key at the end still invalidates the match.
		query ??= parseQuery(url.search.slice(1), '&', '=', { maxKeys: 0 });
		if (!Object.keys(query).every(key => Object.hasOwn(route.searchParams, key))) continue;

		let search: typeof route.Infer.SearchOutput;
		try {
			search = route.searchSchema.parse(query);
		} catch {
			continue;
		}
		// Route0 reuses default Date instances across calls.
		return {
			read,
			params,
			search: mutableDefault ? structuredClone(search) : search,
			mimeType: listing.mimeType,
		};
	}

	if (typeof query === 'undefined') return fallback;
}
