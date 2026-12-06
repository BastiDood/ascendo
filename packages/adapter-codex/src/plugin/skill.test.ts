import { describe, expect, test } from 'vitest';

import { skillNameOf } from './skill.ts';

describe(skillNameOf, () => {
	test('takes the name of the front matter over the directory', () => {
		expect.assertions(1);

		expect(skillNameOf('---\nname: triage-issues\n---\nBody.', 'triage.v2')).toBe(
			'triage-issues',
		);
	});

	test('falls back to the directory without a usable name', () => {
		expect.assertions(4);

		expect(skillNameOf('---\ndescription: Triage.\n---\n', 'triage.v2')).toBe('triage.v2');
		expect(skillNameOf('---\nname: "  "\n---\n', 'triage.v2')).toBe('triage.v2');
		expect(skillNameOf('No front matter.', 'triage.v2')).toBe('triage.v2');
		expect(skillNameOf('---\nname: [\n---\n', 'triage.v2')).toBe('triage.v2');
	});
});
