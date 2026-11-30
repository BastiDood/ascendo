import { dirname, join, resolve } from 'node:path';

import { describe, expect, test } from 'vitest';

import { layoutOf } from './html.ts';

describe(layoutOf, () => {
	test('puts the page next to its report and links the assets that the reports directory shares', () => {
		expect.assertions(4);

		const file = join('local', 'reports', 'claude', '3f2a9c1e.json');
		const { page, assets, links } = layoutOf({
			file,
			script: 'report-0123.js',
			stylesheet: 'report-4567.css',
		});

		expect(page).toBe(join('local', 'reports', 'claude', '3f2a9c1e.html'));
		expect(resolve(assets)).toBe(resolve('local', 'reports', 'assets'));
		expect(resolve(dirname(page), links.script)).toBe(resolve(assets, 'report-0123.js'));
		expect(resolve(dirname(page), links.stylesheet)).toBe(resolve(assets, 'report-4567.css'));
	});
});
