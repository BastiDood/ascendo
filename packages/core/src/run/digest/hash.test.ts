import { describe, expect, test } from 'vitest';

import { digestEntries, digestValue, hashFile } from './hash.ts';

const encoder = new TextEncoder();

describe(digestEntries, () => {
	test('a CRLF checkout and an LF checkout agree', () => {
		expect.assertions(1);

		const lf = digestEntries([entry('+prompt.md', 'Who owns\nthe bug?\n')]);
		const crlf = digestEntries([entry('+prompt.md', 'Who owns\r\nthe bug?\r\n')]);

		expect(crlf).toBe(lf);
	});

	test('the order of the files does not matter', () => {
		expect.assertions(1);

		const a = entry('a.ts', 'a');
		const b = entry('b.ts', 'b');

		expect(digestEntries([a, b])).toBe(digestEntries([b, a]));
	});

	test('a renamed or edited file changes the digest', () => {
		expect.assertions(2);

		const original = digestEntries([entry('a.ts', 'a')]);

		expect(digestEntries([entry('b.ts', 'a')])).not.toBe(original);
		expect(digestEntries([entry('a.ts', 'b')])).not.toBe(original);
	});

	test('binary content keeps its CR bytes', () => {
		expect.assertions(1);

		expect(hashFile(new Uint8Array([0, 13, 10]))).not.toBe(hashFile(new Uint8Array([0, 10])));
	});
});

function entry(path: string, text: string) {
	return { path, hash: hashFile(encoder.encode(text)) };
}

describe(digestValue, () => {
	test('store digests preserve lexical key order and JSON escaping', () => {
		expect.assertions(1);

		const value = { 2: true, 10: false, nested: [null, { z: '\uD800', a: '"\n' }] };

		expect(digestValue(value)).toBe(
			'9638e76dd316ae783f13399e4ab92f7df7739314cf578d2cbfe96ef81b0d2e28',
		);
	});

	test('the order of object keys does not matter', () => {
		expect.assertions(1);

		expect(digestValue({ model: 'opus', effort: 'high' })).toBe(
			digestValue({ effort: 'high', model: 'opus' }),
		);
	});

	test('a changed value changes the digest', () => {
		expect.assertions(2);

		expect(digestValue({ model: 'opus' })).not.toBe(digestValue({ model: 'sonnet' }));
		expect(digestValue([1, 2])).not.toBe(digestValue([2, 1]));
	});
});
