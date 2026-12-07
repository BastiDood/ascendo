import { describe, expect, test } from 'vitest';

import { SkillFrontMatterError, skillOf } from './skill.ts';

describe(skillOf, () => {
	test('takes the name of the front matter over the directory', () => {
		expect.assertions(1);

		const { name } = skillOf(skill(['name: triage-issues']), 'triage.v2');

		expect(name).toBe('triage-issues');
	});

	test('collapses each run of whitespace in the name, as Codex does', () => {
		expect.assertions(1);

		const { name } = skillOf(
			skill([String.raw`name: "  triage \u0085 issues\t"`]),
			'triage.v2',
		);

		expect(name).toBe('triage issues');
	});

	test('falls back to the directory without a name', () => {
		expect.assertions(1);

		const names = [
			skillOf(skill([]), 'triage v2'),
			skillOf(skill(['name: "  "']), 'triage.v2'),
			skillOf(skill(['name: ~']), 'triage.v2'),
		].map(({ name }) => name);

		expect(names).toStrictEqual(['triage v2', 'triage.v2', 'triage.v2']);
	});

	test('finds the front matter by lines that trim to ---', () => {
		expect.assertions(1);

		const indented = '  ---\r\ndescription: Triage.\r\n\t---  \r\nBody.\r\n';
		const inline = '---\ndescription: a --- b\n---\nBody.\n';

		const ends = [skillOf(indented, 'triage'), skillOf(inline, 'triage')].map(({ end }) => end);

		expect(ends).toStrictEqual([
			'  ---\ndescription: Triage.\n\t---  '.length,
			'---\ndescription: a --- b\n---'.length,
		]);
	});

	test.for([
		['no front matter', 'Body.\n'],
		['an empty front matter', '---\n---\nBody.\n'],
		['no closing line', '---\ndescription: Triage.\n'],
		['a BOM before its opening line', '\uFEFF---\ndescription: Triage.\n---\n'],
		['an opening line with text', '--- x\ndescription: Triage.\n---\n'],
	] as const)('rejects a SKILL.md with %s', ([, text]) => {
		expect.assertions(1);

		expect(() => skillOf(text, 'triage')).toThrow(
			expect.objectContaining({ name: SkillFrontMatterError.name, problem: 'missing' }),
		);
	});

	test.for([
		['description', ['name: triage']],
		['description', [String.raw`description: " \t "`]],
		['description', ['description: [Triage.]']],
		['name', ['name: [triage]', 'description: Triage.']],
		['name', [`name: ${'n'.repeat(65)}`, 'description: Triage.']],
		['metadata', ['description: Triage.', 'metadata: Short.']],
		['metadata', ['description: Triage.', 'metadata: [Short.]']],
		['metadata', ['description: Triage.', 'metadata:', '  short-description: [Short.]']],
	] as const)('rejects a front matter with no valid %s', ([problem, lines]) => {
		expect.assertions(1);

		expect(() => skillOf(`---\n${lines.join('\n')}\n---\n`, 'triage')).toThrow(
			expect.objectContaining({ name: SkillFrontMatterError.name, problem }),
		);
	});

	test('accepts a metadata that is empty or has a short description', () => {
		expect.assertions(1);

		const names = [
			skill(['metadata:']),
			skill(['metadata:', '  short-description: Triage.', '  other: [1]']),
			skill(['metadata:', '  short-description:']),
		].map(text => {
			const { name } = skillOf(text, 'triage');
			return name;
		});

		expect(names).toStrictEqual(['triage', 'triage', 'triage']);
	});

	test('rejects YAML that Codex quotes on its retry', () => {
		expect.assertions(1);

		expect(() => skillOf(skill(['name: Build for AWS: ECS']), 'triage')).toThrow(
			expect.objectContaining({ name: 'YAMLParseError' }),
		);
	});
});

/** A `SKILL.md` with `lines` and a description in its front matter. */
function skill(lines: readonly string[]) {
	return `---\n${[...lines, 'description: Triage issues.'].join('\n')}\n---\nBody.\n`;
}
