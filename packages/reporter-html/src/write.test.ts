import { dirname, join, resolve } from 'node:path';

import { describe, expect, test } from 'vitest';

import { layoutOf } from './write.ts';

describe(layoutOf, () => {
	test('names the page after its report and links the assets that every harness shares', () => {
		expect.assertions(3);

		const { page, links } = layoutOf('html', {
			harness: 'claude',
			file: join('local', 'reports', 'claude', '3f2a9c1e.json'),
			script: 'report-0123.js',
			stylesheet: 'report-4567.css',
		});

		expect(page).toBe(join('html', 'harnesses', 'claude', '3f2a9c1e.html'));
		expect(resolve(dirname(page), links.script)).toBe(resolve('html/assets/report-0123.js'));
		expect(resolve(dirname(page), links.stylesheet)).toBe(
			resolve('html/assets/report-4567.css'),
		);
	});
});
