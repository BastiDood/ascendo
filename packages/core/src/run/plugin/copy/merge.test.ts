import { describe, expect, test } from 'vitest';

import { mergeFiles } from './merge.ts';

describe(mergeFiles, () => {
	test('places each file of overlapping plugins once', () => {
		expect.assertions(1);

		const merged = mergeFiles([
			{ path: '', files: ['.claude-plugin/marketplace.json'], packages: [] },
			{
				path: '',
				files: ['.claude-plugin/marketplace.json', 'plugins/a/SKILL.md'],
				packages: ['plugins/a/node_modules'],
			},
			{ path: 'plugins/a', files: ['SKILL.md'], packages: ['node_modules'] },
		]);

		expect(merged).toStrictEqual({
			files: ['.claude-plugin/marketplace.json', 'plugins/a/SKILL.md'],
			packages: ['plugins/a/node_modules'],
		});
	});

	test('links no packages that hold a plugin, whose copy would then change the original', () => {
		expect.assertions(1);

		const merged = mergeFiles([
			{ path: '', files: [], packages: ['node_modules'] },
			{ path: 'node_modules/a', files: ['SKILL.md'], packages: ['node_modules'] },
		]);

		expect(merged).toStrictEqual({
			files: ['node_modules/a/SKILL.md'],
			packages: ['node_modules/a/node_modules'],
		});
	});
});
