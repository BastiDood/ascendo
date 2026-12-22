import { dirname, join, resolve } from 'node:path';

import { describe, expect, test } from 'vitest';

import { layoutOf } from './write.ts';

describe(layoutOf, () => {
	test('the HTML filename preserves seconds and the report ID', () => {
		expect.assertions(1);
		const { page } = layoutOf('html', {
			harness: 'fixture',
			file: '2026-12-21T105944.123456Z-full-abcd.json',
		});
		expect(page).toBe(
			join('html', '+harnesses', 'fixture', '2026-12-21T105944Z-full-abcd.html'),
		);
	});

	test('names the page after its report and links the assets that every harness shares', () => {
		expect.assertions(2);

		const { page, assetBase } = layoutOf('html', {
			harness: 'claude',
			file: join('local', 'reports', 'claude', '3f2a9c1e.json'),
		});

		expect(page).toBe(join('html', '+harnesses', 'claude', '3f2a9c1e.html'));
		expect(resolve(dirname(page), `${assetBase}report.js`)).toBe(
			resolve('html/+assets/report.js'),
		);
	});
});
