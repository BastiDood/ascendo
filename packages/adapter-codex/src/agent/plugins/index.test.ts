import { join } from 'node:path';

import { describe, expect, test } from 'vitest';

import { scope } from '#plugin/scope.ts';

import { skillsIn } from './index.ts';

const encoder = new TextEncoder();

describe(skillsIn, () => {
	test('lists each skill of the scope by its front-matter name and its install directory', () => {
		expect.assertions(1);

		const files = new Map([
			[
				'skills/triage.v2/SKILL.md',
				'---\nname: triage-issues\ndescription: Triage.\n---\nTriage.\n',
			],
			['skills/triage.v2/references/labels.md', '# Labels\n'],
		]);
		const plugin = {
			name: 'probe',
			scope: scope({
				name: 'probe',
				directory: 'probe',
				files: new Map(files.entries().map(([path, text]) => [path, encoder.encode(text)])),
			}),
		};

		expect(skillsIn(plugin, 'install')).toStrictEqual([
			{
				directory: join('install', 'skills/triage.v2'),
				skill: {
					kind: 'skill',
					plugin: 'probe',
					name: 'triage-issues',
					excerpt: 'probe:body:skills/triage.v2/SKILL.md',
				},
			},
		]);
	});
});
