import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { databaseFileOf } from './snapshot.ts';

describe(databaseFileOf, () => {
	test('stores a plugin fake below its plugin, because a file name cannot hold a colon', () => {
		expect.assertions(2);

		expect(databaseFileOf('clock')).toBe('clock.db');
		expect(databaseFileOf('plugin:issues:tracker')).toBe(
			join('plugins', 'issues', 'tracker.db'),
		);
	});
});
