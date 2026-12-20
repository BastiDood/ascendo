import { dirname, join, resolve } from 'node:path';

import { describe, expect, test } from 'vitest';

import { layoutOf } from './write.ts';

describe(layoutOf, () => {
	test('names the page after its report and links the assets that every harness shares', () => {
		expect.assertions(2);

		const { page, assetBase } = layoutOf('html', {
			harness: 'claude',
			file: join('local', 'reports', 'claude', '3f2a9c1e.json'),
		});

		expect(page).toBe(join('html', 'harnesses', 'claude', '3f2a9c1e.html'));
		expect(resolve(dirname(page), `${assetBase}report.js`)).toBe(
			resolve('html/assets/report.js'),
		);
	});
});
