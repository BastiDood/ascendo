import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { create } from 'node:vfs';

import { assert, expect, test } from 'vitest';

import { createTemplate, ServerDatabase } from '#run/database.ts';
import type { DigestedServer } from '#run/invocation.ts';
import { readDatabase } from '#run/snapshot.ts';

import { SessionDatabases } from './databases.ts';

test('named and collective selections share handles and preserve Server Set order', async () => {
	expect.assertions(6);

	using fs = create();
	const directory = fs.mount();
	const { bytes } = await createTemplate({
		schema: {},
		stateful: false,
		sql: 'CREATE TABLE items (id INTEGER)',
	});
	const snapshot = Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength);
	const world = ['accounts', 'orders', 'shipping', 'billing'].map(id => ({
		server: { id, database: new ServerDatabase({}), schema: {}, tools: [], stateful: false },
		inserts: [],
		tools: [],
	}));
	const servers = new Map<string, DigestedServer>();
	for (const { server } of world) {
		servers.set(server.id, {
			server,
			digest: '',
			full: '',
			external: [],
			handlers: new Map<string, string>(),
		});
	}

	let client: DatabaseSync;
	{
		using databases = new SessionDatabases(
			servers,
			{ get: readDatabase.bind(null, directory) },
			world,
		);
		await writeFile(join(directory, 'accounts.db'), snapshot);
		await databases.load('accounts');

		await writeFile(join(directory, 'billing.db'), snapshot);
		const first = databases.load('billing');
		expect(databases.load('billing')).toBe(first);
		await first;

		const billing = databases.handles.get('billing');
		assert.instanceOf(billing, DatabaseSync);
		client = billing;
		expect(databases.load('billing')).toBeUndefined();

		await writeFile(join(directory, 'shipping.db'), snapshot);
		await databases.load('shipping');
		await writeFile(join(directory, 'orders.db'), snapshot);
		await databases.load();
		expect(databases.handles.keys().toArray()).toStrictEqual([
			'accounts',
			'orders',
			'shipping',
			'billing',
		]);
		expect(databases.handles.get('billing')).toBe(billing);
		expect(client.isOpen).toBe(true);
	}
	expect(client.isOpen).toBe(false);
});
