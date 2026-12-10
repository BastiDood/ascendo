import { describe, expect, test } from 'vitest';

import { observationsOf } from './observed.ts';

const SOURCE = {
	plugins: {
		p: {
			full: 'p1',
			surface: 'ps1',
			scope: 'pm1',
			executes: false,
			excerpts: { 'p:body:skills/a/SKILL.md': 'a1', 'p:body:skills/b/SKILL.md': 'b1' },
		},
		q: {
			full: 'q1',
			surface: 'qs1',
			scope: 'qm1',
			executes: true,
			excerpts: { 'q:body:skills/c/SKILL.md': 'c1' },
		},
	},
};

describe(observationsOf, () => {
	test('collects the union of the runs of each condition by each plugin of its set', () => {
		expect.assertions(1);

		const observed = observationsOf(
			{
				...SOURCE,
				definitions: {
					both: { digest: 'd1', plugins: ['p', 'q'], shared: [] },
					alone: { digest: 'd2', plugins: ['p'], shared: [] },
				},
			},
			[
				run('both', { 'p:body:skills/a/SKILL.md': 'a1' }),
				run('both', { 'p:body:skills/b/SKILL.md': 'b0', 'q:*': 'q1' }),
				run('alone', { 'p:body:skills/a/SKILL.md': 'a1' }),
				{ case: 'alone', condition: 'baseline', observed: { whole: [], excerpts: {} } },
			],
		);

		expect(observed).toStrictEqual({
			// `q` runs code, so that both plugins of the set have their full digest as their surface.
			both: {
				baseline: {},
				plugin: {
					p: {
						surface: 'p1',
						scope: 'pm1',
						excerpts: {
							'p:body:skills/a/SKILL.md': 'a1',
							'p:body:skills/b/SKILL.md': 'b0',
						},
					},
					q: { surface: 'q1', scope: 'qm1', excerpts: { 'q:*': 'q1' } },
				},
			},
			alone: {
				baseline: {},
				plugin: {
					p: {
						surface: 'ps1',
						scope: 'pm1',
						excerpts: { 'p:body:skills/a/SKILL.md': 'a1' },
					},
				},
			},
		});
	});
});

function run(id: string, excerpts: Record<string, string>) {
	return { case: id, condition: 'plugin', observed: { whole: [], excerpts } } as const;
}
