import { expect, test } from 'vitest';

import { SessionDatabases } from './databases.ts';

test('a Code Grader cannot load a Fake Server outside the Server Set', () => {
	expect.assertions(1);
	using databases = new SessionDatabases('databases', []);
	expect(() => {
		databases.load('billing');
	}).toThrow(expect.objectContaining({ name: 'UnknownGraderDatabaseError', server: 'billing' }));
});
