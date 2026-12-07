import { describe, expect, test } from 'vitest';
import { YAMLParseError } from 'yaml';

import { FrontMatterMappingError, parseFrontMatter, splitFrontMatter } from './front.ts';

describe(parseFrontMatter, () => {
	test('merges a merge key as Claude Code does', () => {
		expect.assertions(1);

		const table = parseFrontMatter('base: &base\n  hooks: {}\n<<: *base\n');

		expect(table.get('hooks')).toStrictEqual({});
	});

	test('reads an empty front matter as no keys', () => {
		expect.assertions(1);

		expect(parseFrontMatter('')).toStrictEqual(new Map<string, unknown>());
	});

	test('rejects duplicate keys', () => {
		expect.assertions(1);

		expect(() => parseFrontMatter("description: A.\ndescription: ''\n")).toThrow(
			YAMLParseError,
		);
	});

	test('rejects a front matter that is no mapping', () => {
		expect.assertions(2);

		expect(() => parseFrontMatter('- name: a\n')).toThrow(FrontMatterMappingError);
		expect(() => parseFrontMatter('name\n')).toThrow(FrontMatterMappingError);
	});

	test('rejects a line indented by a tab', () => {
		expect.assertions(1);

		expect(() => parseFrontMatter('hooks:\n\tStop: []\n')).toThrow(YAMLParseError);
	});
});

const SKILL = '---\nname: triage\ndescription: Triage issues.\n---\n\nReply with TRIAGED.\n';

describe(splitFrontMatter, () => {
	test('splits after the closing delimiter and the whitespace that follows it', () => {
		expect.assertions(1);

		expect(splitFrontMatter(SKILL)).toStrictEqual({
			front: '---\nname: triage\ndescription: Triage issues.\n---\n\n',
			yaml: 'name: triage\ndescription: Triage issues.\n',
			body: 'Reply with TRIAGED.\n',
		});
	});

	test('keeps every character so that an edit anywhere changes a half', () => {
		expect.assertions(2);

		const text = '\uFEFF---  \n\nname: a\n---\nbody\n---\nmore';
		const { front, body } = splitFrontMatter(text);

		expect(`${front}${body}`).toBe(text);
		expect(front).toBe('\uFEFF---  \n\nname: a\n---\n');
	});

	test('takes the YAML after the last line break that opens the front matter', () => {
		expect.assertions(1);

		const { yaml } = splitFrontMatter('---  \n \nname: a\n---\nbody');

		expect(yaml).toBe('name: a\n');
	});

	test('closes the front matter at the first --- anywhere, as Claude Code does', () => {
		expect.assertions(1);

		expect(splitFrontMatter('---\ndescription: a --- b\n---\nbody')).toStrictEqual({
			front: '---\ndescription: a --- ',
			yaml: 'description: a ',
			body: 'b\n---\nbody',
		});
	});

	test('turns CRLF into LF', () => {
		expect.assertions(1);

		expect(splitFrontMatter(SKILL.replaceAll('\n', '\r\n'))).toStrictEqual(
			splitFrontMatter(SKILL),
		);
	});

	test('gives the whole text as the body without front matter', () => {
		expect.assertions(3);

		expect(splitFrontMatter('Reply.\n')).toStrictEqual({
			front: '',
			yaml: '',
			body: 'Reply.\n',
		});
		expect(splitFrontMatter('---\nname: a\n')).toStrictEqual({
			front: '',
			yaml: '',
			body: '---\nname: a\n',
		});
		expect(splitFrontMatter(' ---\nname: a\n---\n')).toStrictEqual({
			front: '',
			yaml: '',
			body: ' ---\nname: a\n---\n',
		});
	});
});
