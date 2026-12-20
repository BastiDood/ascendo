import { expect, test } from 'vitest';

import { reportReferences } from './references.ts';

test('keeps report identity across Harnesses and rejects unrelated Resource links', () => {
	expect.assertions(1);
	const id = '0123456789abcdef9876543210fedcba';
	const reports = [
		{ json: `ascendo://reports/first/${id}.json` },
		{ json: `https://reports/first/${id}.json` },
		{ json: `ascendo://reports/../${id}.json` },
		{ json: 'ascendo://reports/first/01234567.json' },
		{ json: `ascendo://reports/second-2/${id}.json` },
	];
	expect(reportReferences({ reports }).toArray()).toStrictEqual([
		{ harness: 'first', base: `ascendo://reports/first/${id}` },
		{ harness: 'second-2', base: `ascendo://reports/second-2/${id}` },
	]);
});
