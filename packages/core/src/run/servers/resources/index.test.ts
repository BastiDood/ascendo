import { assert, describe, expect, expectTypeOf, test } from 'vitest';
import type { z } from 'zod';

import { mcpContentOf, mcpResourceOf } from '#adapter/mcp.ts';
import { resourceTemplate, type ResourceData, type Resources } from '#contract/resources.ts';
import { formatError } from '#errors.ts';

import {
	ResourcesModule,
	type ResourceCatalog,
	FakeResourceError,
	ServedResources,
} from './index.ts';

describe(ServedResources, () => {
	const baseUri = 'tracker://issues';
	const issue = resourceTemplate({
		baseUri,
		template: '/:id[int]&view(summary|full)=summary&related[int][]',
		name: 'issue',
		mimeType: 'application/json',
		read({ params, search }) {
			expectTypeOf(params).toEqualTypeOf<{ id: number }>();
			expectTypeOf(search.view).toEqualTypeOf<'summary' | 'full'>();
			expectTypeOf(search.related).toEqualTypeOf<number[]>();
			return { text: JSON.stringify({ params, search }) };
		},
	});

	test.for([
		'docs/{id}',
		'search?q',
		'section#part',
		'search&__proto__',
		'Team Notes/:id',
		'r\u00E9sum\u00E9/:id',
	])('rejects an unservable template %s', pattern => {
		expect.assertions(1);
		expect(() =>
			prepare({
				templates: [
					resourceTemplate({
						baseUri,
						template: `/${pattern}`,
						name: 'invalid',
						read: () => ({ text: 'unused' }),
					}),
				],
			}),
		).toThrow('Route0');
	});

	test('rejects duplicate advertised templates', () => {
		expect.assertions(1);
		expect(() => open({ templates: [issue, issue] })).toThrow('must be unique');
	});

	test('advertises static metadata without the payload and resolves exact URIs first', async () => {
		expect.assertions(3);
		const uri = 'tracker://issues/7';
		const server = open({
			resources: {
				[uri]: { name: 'guide', mimeType: 'text/plain', text: 'Issue tracker guide' },
			},
			templates: [issue],
		});

		expect(server.resources).toStrictEqual([{ uri, name: 'guide', mimeType: 'text/plain' }]);
		expect(server.templates).toStrictEqual([
			{
				uriTemplate: 'tracker://issues/{id}{?view,related*}',
				name: 'issue',
				mimeType: 'application/json',
			},
		]);
		await expect(server.read(uri)).resolves.toStrictEqual({
			uri,
			mimeType: 'text/plain',
			text: 'Issue tracker guide',
		});
	});

	test('calls the first accepting template with typed search values', async () => {
		expect.assertions(1);
		const server = open({
			templates: [
				issue,
				resourceTemplate({
					baseUri,
					template: '/42&view(summary|full)=summary&related[int][]',
					name: 'alternate',
					read: () => ({ text: 'The more specific route was second.' }),
				}),
			],
		});
		const uri = 'tracker://issues/42?view=full&related=7&related=8';
		const data = { params: { id: 42 }, search: { view: 'full', related: [7, 8] } };

		await expect(server.read(uri)).resolves.toStrictEqual({
			uri,
			mimeType: 'application/json',
			text: JSON.stringify(data),
		});
	});

	test('tries a later template after an invalid query and reserves failed routes', async () => {
		expect.assertions(4);
		const unavailable = new Map<number, ResourceData>();
		const server = open({
			templates: [
				issue,
				resourceTemplate({
					baseUri,
					template: '/:id[int]&raw[bool]!',
					name: 'raw issue',
					read: ({ params: { id }, search: { raw } }) => ({
						text: `Issue ${id}: ${raw}`,
					}),
				}),
				resourceTemplate({
					baseUri: 'tracker://unavailable',
					template: '/:id[int]',
					name: 'unavailable issue',
					read: ({ params: { id } }) => unavailable.get(id),
				}),
			],
			read: ({ uri }) => ({ text: uri }),
		});
		const uri = 'tracker://issues/42?raw=true';

		await expect(server.read(uri)).resolves.toStrictEqual({ uri, text: 'Issue 42: true' });
		await expect(server.read('tracker://issues/42?view=invalid')).resolves.toBeUndefined();
		await expect(server.read('tracker://unavailable/42')).resolves.toBeUndefined();
		const fallback = 'tracker://legacy/42?note=a%2Fb';
		await expect(server.read(fallback)).resolves.toStrictEqual({
			uri: fallback,
			text: fallback,
		});
	});

	test.for(['=1', 'constructor=1', '%5F%5Fproto%5F%5F=x', 'view=full&prototype=1'])(
		'keeps the path claim when decoding would discard a query name in %s',
		async query => {
			expect.assertions(1);
			const server = open({ templates: [issue], read: ({ uri }) => ({ text: uri }) });
			await expect(server.read(`tracker://issues/7?${query}`)).resolves.toBeUndefined();
		},
	);

	test('keeps SDK mutations out of other Sessions', async () => {
		expect.assertions(4);
		const uri = 'tracker://guide';
		const metadata = { ui: { theme: 'light' } };
		const catalog = prepare({
			resources: { [uri]: { name: 'guide', text: 'hello', _meta: metadata } },
			templates: [issue],
		});
		const first = serve(catalog);
		// oxlint-disable-next-line slopstopper/no-premature-declaration -- both Sessions must exist before the SDK mutates the first
		const second = serve(catalog);
		const [listing] = first.resources;
		const [template] = first.templates;
		const body = await first.read(uri);

		const mutable = mcpResourceOf(required(template));
		Object.assign(mutable, { mimeType: 'text/plain' });
		const { _meta: listed } = mcpResourceOf(required(listing));
		const { _meta: returned } = mcpContentOf(required(body));

		assert(typeof listed !== 'undefined');
		assert(typeof returned !== 'undefined');

		const ui = required(listed.ui);
		const data = required(returned.ui);
		expect(ui).not.toBe(data);
		changeTheme(ui);
		changeTheme(data);
		expect(second.resources).toStrictEqual([
			{ uri, name: 'guide', _meta: { ui: { theme: 'light' } } },
		]);
		await expect(second.read(uri)).resolves.toStrictEqual({
			uri,
			text: 'hello',
			_meta: { ui: { theme: 'light' } },
		});
		await expect(second.read('tracker://issues/7')).resolves.toMatchObject({
			mimeType: 'application/json',
		});
	});

	test('reports invalid asynchronous content as a Session failure', async () => {
		expect.assertions(2);
		const failed = new AbortController();
		const server = serve(
			prepare({
				async read() {
					await Promise.resolve();
					return { blob: 'invalid!' };
				},
			}),
			failed,
		);
		await expect(server.read('tracker://bad')).rejects.toBeInstanceOf(FakeResourceError);
		expect(failed.signal.reason).toBeInstanceOf(FakeResourceError);
	});

	test('reports a failed reader to the Session and preserves the cause', async () => {
		expect.assertions(2);
		const uri = 'tracker://fail';
		const cause = new Error('The fixture is missing.');
		const failed = new AbortController();
		const server = serve(
			prepare({
				read() {
					throw cause;
				},
			}),
			failed,
		);
		await expect(server.read(uri)).rejects.toMatchObject({ uri, server: 'tracker', cause });
		expect(failed.signal.reason).toBeInstanceOf(FakeResourceError);
	});

	test('isolates mutable query defaults across Sessions', async () => {
		expect.assertions(2);
		const catalog = prepare({
			templates: [
				resourceTemplate({
					baseUri,
					template: '/daily&from[date]=2026-01-01',
					name: 'daily',
					read({ search: { from } }) {
						from.setUTCDate(from.getUTCDate() + 1);
						return { text: from.toISOString() };
					},
				}),
			],
		});
		const uri = 'tracker://issues/daily';
		const expected = { text: '2026-01-02T00:00:00.000Z' };
		await expect(serve(catalog).read(uri)).resolves.toMatchObject(expected);
		await expect(serve(catalog).read(uri)).resolves.toMatchObject(expected);
	});

	test('keeps overlapping reads independent across Sessions', async () => {
		expect.assertions(2);

		const catalog = prepare({
			templates: [
				resourceTemplate({
					baseUri,
					template: '/:id[int]&tag[]',
					name: 'tags',
					async read({ params, search }) {
						await Promise.resolve();
						return { text: [params.id, ...search.tag].join('|') };
					},
				}),
			],
		});
		const [first, second] = await Promise.all([
			serve(catalog).read('tracker://issues/1?tag=a+b&tag=c%2Bd'),
			serve(catalog).read('tracker://issues/2?tag=x'),
		]);
		expect(first).toMatchObject({ text: '1|a b|c+d' });
		expect(second).toMatchObject({ text: '2|x' });
	});

	test('checks undeclared names past the default query parser limit', async () => {
		expect.assertions(1);
		const server = open({ templates: [issue], read: ({ uri }) => ({ text: uri }) });
		const uri = `tracker://issues/7?${'related=1&'.repeat(1000)}unknown=1`;
		await expect(server.read(uri)).resolves.toBeUndefined();
	});

	test.for([
		'tracker://issues//other/7',
		'tracker://issues//other:foo/7',
		'not a URL',
		'tracker://issues/42#notes',
	])('passes the unclaimed identifier %s to the raw reader unchanged', async uri => {
		expect.assertions(1);
		const server = open({ templates: [issue], read: ({ uri: raw }) => ({ text: raw }) });

		await expect(server.read(uri)).resolves.toStrictEqual({ uri, text: uri });
	});
});

function open(resources: Resources) {
	const catalog = prepare(resources);
	return serve(catalog);
}

function changeTheme(value: unknown) {
	if (typeof value !== 'object' || value === null) throw new TypeError('Missing UI metadata.');
	Object.assign(value, { theme: 'dark' });
}

function required<Value>(value: Value | undefined) {
	if (typeof value === 'undefined') throw new TypeError('Missing Resource data.');
	return value;
}

function prepare(resources: Resources) {
	let parsed: z.infer<typeof ResourcesModule>;
	try {
		parsed = ResourcesModule.parse({ default: resources });
	} catch (error) {
		throw new Error(formatError(error), { cause: error });
	}
	return parsed.default;
}

function serve(catalog: ResourceCatalog, failed = new AbortController()) {
	return new ServedResources(
		'tracker',
		catalog,
		{
			async withSnapshot(read) {
				return await read({
					get db(): never {
						throw new Error('These reads do not need a database.');
					},
				});
			},
		},
		failure => {
			failed.abort(failure);
		},
	);
}
