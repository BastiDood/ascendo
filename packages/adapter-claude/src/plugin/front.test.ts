import { describe, expect, test } from 'vitest';
import { YAMLParseError } from 'yaml';

import { attributesOf, attributesOfDocument } from './front.ts';

describe(attributesOfDocument, () => {
	test('reads the keys that shape a unit', () => {
		expect.assertions(1);

		expect(
			attributesOfDocument({
				name: 'triage',
				description: '  ',
				paths: 'x',
				hooks: null,
				skills: ['a', 'probe:b'],
			}),
		).toStrictEqual({
			name: 'triage',
			described: false,
			paths: true,
			hooks: false,
			skills: ['a', 'probe:b'],
		});
	});

	test('reads one skill name as a list and `*` as every skill', () => {
		expect.assertions(1);

		const documents = [{ skills: 'a' }, { skills: ['a', '*'] }];

		expect(
			documents.map(document => {
				const { skills } = attributesOfDocument(document);
				return skills;
			}),
		).toStrictEqual([['a'], ['*']]);
	});

	test('rejects a value of the wrong shape', () => {
		expect.assertions(1);

		const documents = [
			{ name: 2026 },
			{ description: ['A.'] },
			{ skills: 'a, b' },
			{ skills: ['a b'] },
			{ skills: [' a'] },
			{ skills: [''] },
			{ skills: [1] },
		];

		expect(
			documents.map(document => {
				try {
					attributesOfDocument(document);
					return false;
				} catch (error) {
					return error instanceof SyntaxError;
				}
			}),
		).toStrictEqual(documents.map(() => true));
	});
});

describe(attributesOf, () => {
	test('merges a merge key as Claude Code does', () => {
		expect.assertions(1);

		const { hooks } = attributesOf(front(['base: &base', '  hooks: {}', '<<: *base']));

		expect(hooks).toBe(true);
	});

	test('rejects a line indented by a tab', () => {
		expect.assertions(1);

		expect(() => attributesOf(front(['hooks:', '\tStop: []']))).toThrow(YAMLParseError);
	});
});

function front(lines: readonly string[]) {
	return `---\n${lines.join('\n')}\n---\n`;
}
