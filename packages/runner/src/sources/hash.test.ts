import { hash } from 'node:crypto';

import { describe, expect, test } from 'vitest';

import {
	digestOrdered,
	digestEntries,
	digestSources,
	digestValue,
	encodeReach,
	hashFile,
	workspaceHashes,
} from '#digest.ts';

const encoder = new TextEncoder();

describe(workspaceHashes, () => {
	test('retains a line-ending change even when the Store can reuse the digest', () => {
		expect.assertions(3);
		const crlf = encoder.encode('a\r\nb');
		const lf = encoder.encode('a\nb');
		const { exact, portable } = workspaceHashes(crlf);
		expect(exact).toBe(hash('sha256', crlf));
		expect(portable).toBe(hashFile(lf));
		const { exact: lfHash } = workspaceHashes(lf);
		expect(lfHash).not.toBe(exact);
	});

	test('keeps lone carriage returns and binary line endings intact', () => {
		expect.assertions(3);
		for (const content of [
			encoder.encode('a\rb'),
			new Uint8Array([0, 13, 10]),
			new Uint8Array([255, 13, 10]),
		]) {
			const exact = hash('sha256', content);
			expect(workspaceHashes(content)).toStrictEqual({ exact, portable: exact });
		}
	});
});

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

test('resolved imports retain the canonical Store digest', () => {
	expect.assertions(1);

	const entries = [entry('index.ts', 'export {}')];
	const files = digestEntries(entries);
	const resolutions = ['a.ts', 'b.ts'];
	expect(digestSources(entries, resolutions)).toBe(digestValue({ resolutions, files }));
});

function entry(path: string, text: string) {
	return { path, hash: hashFile(encoder.encode(text)) };
}

test('the Reach uses canonical order for both its contents and its name', () => {
	expect.assertions(2);

	const { digest, content } = encodeReach(new Set(['z', 'a']));
	expect(digest).toBe(digestValue(['a', 'z']));
	expect(content).toBe(`${JSON.stringify(['a', 'z'])}\n`);
});

test('the Tool catalog preserves the order of Tools and schema fields', () => {
	expect.assertions(2);

	const text = { type: 'string' };
	const inputSchema = { type: 'object', properties: { title: text, body: text } } as const;
	const read = { name: 'read', description: 'Read', inputSchema };
	const write = { name: 'write', description: 'Write', inputSchema };
	const digest = digestOrdered([read, write]);
	expect(digestOrdered([write, read])).not.toBe(digest);
	expect(
		digestOrdered([
			{ ...read, inputSchema: { type: 'object', properties: { body: text, title: text } } },
			write,
		]),
	).not.toBe(digest);
});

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
