import { describe, expect, test } from 'vitest';
import { YAMLParseError } from 'yaml';

import { agentAttributesOf, attributesOf, frontMatterOf } from './front.ts';

describe(attributesOf, () => {
	test('reads the keys that shape a skill or a command as Claude Code does', () => {
		expect.assertions(1);

		const documents = [
			{
				name: 'triage',
				description: 'Triages.',
				paths: 'x',
				hooks: { Stop: [] },
				'disable-model-invocation': true,
			},
			{ name: null, description: '  ', paths: '', hooks: false, skills: 'a, b' },
			{ when_to_use: 'When triaging.' },
		];

		expect(
			documents.map(document => attributesOf(new Map(Object.entries(document)))),
		).toStrictEqual([
			{ name: 'triage', described: true, paths: true, hooks: true, invocable: false },
			{ name: '', described: false, paths: false, hooks: false, invocable: true },
			{ name: '', described: true, paths: false, hooks: false, invocable: true },
		]);
	});

	test('rejects a value that Claude Code tolerates but reads otherwise than written', () => {
		expect.assertions(6);

		const cases = [
			{ key: 'name', document: { name: 2026 } },
			{ key: 'name', document: { name: 'x'.repeat(257) } },
			{ key: 'description', document: { description: 7 } },
			{ key: 'description', document: { description: ['A.'] } },
			{ key: 'when_to_use', document: { when_to_use: 7 } },
			{ key: 'disable-model-invocation', document: { 'disable-model-invocation': 'true' } },
		];

		for (const { key, document } of cases) {
			expect(() => attributesOf(new Map(Object.entries(document)))).toThrow(
				expect.objectContaining({ name: 'FrontMatterValueError', problem: key }),
			);
		}
	});
});

describe(agentAttributesOf, () => {
	test('reads the keys that shape an agent as Claude Code does', () => {
		expect.assertions(1);

		const documents = [
			{ name: 'reviewer', skills: 'triage' },
			{ name: null, skills: ['a', '*'] },
			{ description: 7 },
		];

		expect(
			documents.map(document => agentAttributesOf(new Map(Object.entries(document)))),
		).toStrictEqual([
			{ name: 'reviewer', skills: ['triage'] },
			{ name: '', skills: ['a', '*'] },
			{ name: '', skills: [] },
		]);
	});

	test('rejects a value that Claude Code tolerates but reads otherwise than written', () => {
		expect.assertions(7);

		const cases = [
			{ key: 'name', document: { name: 2026 } },
			{ key: 'skills', document: { skills: 'a, b' } },
			{ key: 'skills', document: { skills: 'a(b, c)' } },
			{ key: 'skills', document: { skills: ['a b'] } },
			{ key: 'skills', document: { skills: [' a'] } },
			{ key: 'skills', document: { skills: [''] } },
			{ key: 'skills', document: { skills: [1] } },
		];

		for (const { key, document } of cases) {
			expect(() => agentAttributesOf(new Map(Object.entries(document)))).toThrow(
				expect.objectContaining({ name: 'FrontMatterValueError', problem: key }),
			);
		}
	});
});

describe(frontMatterOf, () => {
	test('merges a merge key as Claude Code does', () => {
		expect.assertions(1);

		const table = frontMatterOf(front(['base: &base', '  hooks: {}', '<<: *base']));

		expect(table.get('hooks')).toStrictEqual({});
	});

	test('reads an empty front matter as empty', () => {
		expect.assertions(1);

		expect(frontMatterOf(front([]))).toStrictEqual(new Map<string, unknown>());
	});

	test('rejects duplicate keys', () => {
		expect.assertions(1);

		expect(() => frontMatterOf(front(['description: A.', "description: ''"]))).toThrow(
			YAMLParseError,
		);
	});

	test('rejects a front matter that is no mapping', () => {
		expect.assertions(1);

		expect(() => frontMatterOf(front(['- name: a']))).toThrow(
			expect.objectContaining({ name: 'FrontMatterValueError', problem: 'mapping' }),
		);
	});

	test('rejects a line indented by a tab', () => {
		expect.assertions(1);

		expect(() => frontMatterOf(front(['hooks:', '\tStop: []']))).toThrow(YAMLParseError);
	});
});

function front(lines: readonly string[]) {
	return `---\n${lines.join('\n')}\n---\n`;
}
