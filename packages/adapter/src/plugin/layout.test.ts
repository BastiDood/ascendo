import { describe, expect, test } from 'vitest';

import { directoriesOf } from './layout.ts';

describe(directoriesOf, () => {
	test('names every directory at any depth once', () => {
		expect.assertions(1);

		const directories = directoriesOf({
			files: ['plugin.json', 'skills/a/SKILL.md', 'skills/a/refs/x.md', 'skills/b/SKILL.md'],
			packages: ['hooks/node_modules'],
		});

		expect(directories.values().toArray().sort()).toStrictEqual([
			'',
			'hooks',
			'skills',
			'skills/a',
			'skills/a/refs',
			'skills/b',
		]);
	});
});
