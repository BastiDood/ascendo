import { describe, expect, test } from 'vitest';

import type { Invoked } from '#adapter/harness.ts';

import { skillsOf, triggersOf } from './invoked.ts';

describe(triggersOf, () => {
	test('keeps the skills and agents of the loaded plugins, each once, by name', () => {
		expect.assertions(1);

		const invoked = [
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
			{ kind: 'agent', plugin: 'probe', name: 'reviewer' },
			{ kind: 'skill', plugin: 'other', name: 'hello' },
			{ kind: 'skill', name: 'compact' },
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
		] satisfies Invoked[];

		expect(triggersOf(invoked, ['probe'])).toStrictEqual([
			{ plugin: 'probe', name: 'hello' },
			{ plugin: 'probe', name: 'reviewer' },
		]);
	});
});

describe(skillsOf, () => {
	test('lists every run of a skill and no agent', () => {
		expect.assertions(1);

		const invoked = [
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
			{ kind: 'agent', plugin: 'probe', name: 'reviewer' },
			{ kind: 'skill', name: 'compact' },
			{ kind: 'skill', plugin: 'probe', name: 'hello' },
		] satisfies Invoked[];

		expect(skillsOf(invoked)).toStrictEqual([
			{ plugin: 'probe', name: 'hello' },
			{ name: 'compact' },
			{ plugin: 'probe', name: 'hello' },
		]);
	});
});
