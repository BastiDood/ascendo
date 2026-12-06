import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { PluginFiles, PluginModel, Unit } from '#adapter/harness.ts';

import {
	checkModel,
	fullDigest,
	isInert,
	modelDigest,
	pluginDigests,
	splitFrontMatter,
	surfaceDigest,
	surfaceDigests,
	unitDigest,
} from './model.ts';

const encoder = new TextEncoder();

const SKILL = '---\nname: triage\ndescription: Triage issues.\n---\n\nReply with TRIAGED.\n';

describe(splitFrontMatter, () => {
	test('splits after the closing delimiter and the whitespace that follows it', () => {
		expect.assertions(1);

		expect(splitFrontMatter(SKILL)).toStrictEqual({
			front: '---\nname: triage\ndescription: Triage issues.\n---\n\n',
			body: 'Reply with TRIAGED.\n',
		});
	});

	test('keeps every character, so that an edit anywhere changes a half', () => {
		expect.assertions(2);

		const text = '\uFEFF---  \n\nname: a\n---\nbody\n---\nmore';
		const { front, body } = splitFrontMatter(text);

		expect(`${front}${body}`).toBe(text);
		expect(front).toBe('\uFEFF---  \n\nname: a\n---\n');
	});

	test('closes the front matter at the first --- anywhere, as Claude Code does', () => {
		expect.assertions(1);

		expect(splitFrontMatter('---\ndescription: a --- b\n---\nbody')).toStrictEqual({
			front: '---\ndescription: a --- ',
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

		expect(splitFrontMatter('Reply.\n')).toStrictEqual({ front: '', body: 'Reply.\n' });
		expect(splitFrontMatter('---\nname: a\n')).toStrictEqual({
			front: '',
			body: '---\nname: a\n',
		});
		expect(splitFrontMatter(' ---\nname: a\n---\n')).toStrictEqual({
			front: '',
			body: ' ---\nname: a\n---\n',
		});
	});
});

describe(isInert, () => {
	test('takes only a Markdown file as text', () => {
		expect.assertions(4);

		expect(isInert('skills/triage/SKILL.md')).toBe(true);
		expect(isInert('skills/triage/notes.MD')).toBe(false);
		expect(isInert('skills/triage/scripts/run.sh')).toBe(false);
		expect(isInert('skills/triage/labels.json')).toBe(false);
	});
});

describe(checkModel, () => {
	test('accepts units that split Markdown files between them', () => {
		expect.assertions(1);

		const model = modelOf([
			unitOf('skills/triage/SKILL.md', {
				names: ['probe:triage'],
				members: [
					{ path: 'skills/triage/SKILL.md', part: 'body' },
					{ path: 'skills/triage/run.sh', part: 'file' },
				],
				includes: ['skills/triage/labels.md'],
			}),
			unitOf('skills/triage/labels.md', {
				members: [{ path: 'skills/triage/labels.md', part: 'body' }],
			}),
		]);

		expect(() => {
			checkModel('claude', PLUGIN, model);
		}).not.toThrow();
	});

	test('rejects an anchor or a member that is no listed file', () => {
		expect.assertions(2);

		expect(() => {
			checkModel('claude', PLUGIN, modelOf([unitOf('skills/gone/SKILL.md')]));
		}).toThrow('claude for plugin probe has a unit at skills/gone/SKILL.md');
		expect(() => {
			checkModel(
				'claude',
				PLUGIN,
				modelOf([
					unitOf('skills/triage/SKILL.md', {
						members: [{ path: 'skills/triage/gone.md', part: 'body' }],
					}),
				]),
			);
		}).toThrow('has the member skills/triage/gone.md');
	});

	test('rejects a part that two units claim', () => {
		expect.assertions(3);

		expect(() => {
			checkModel('claude', PLUGIN, claiming('body', 'body'));
		}).toThrow('gives the body of skills/triage/labels.md to skills/triage/labels.md');
		expect(() => {
			checkModel('claude', PLUGIN, claiming('file', 'body'));
		}).toThrow('but its file to skills/triage/SKILL.md');
		expect(() => {
			checkModel('claude', PLUGIN, claiming('body', 'file'));
		}).toThrow('but its body to skills/triage/SKILL.md');
	});

	test('rejects two units at one anchor and a name of two units', () => {
		expect.assertions(2);

		expect(() => {
			checkModel(
				'claude',
				PLUGIN,
				modelOf([unitOf('skills/triage/SKILL.md'), unitOf('skills/triage/SKILL.md')]),
			);
		}).toThrow('has two units at skills/triage/SKILL.md');
		expect(() => {
			checkModel(
				'claude',
				PLUGIN,
				modelOf([
					unitOf('skills/triage/SKILL.md', { names: ['probe:triage'] }),
					unitOf('skills/triage/labels.md', { names: ['probe:triage'] }),
				]),
			);
		}).toThrow('gives two units the name probe:triage');
	});

	test('rejects an include of no unit and a split of a file that is no Markdown', () => {
		expect.assertions(2);

		expect(() => {
			checkModel(
				'claude',
				PLUGIN,
				modelOf([
					unitOf('skills/triage/SKILL.md', { includes: ['skills/triage/labels.md'] }),
				]),
			);
		}).toThrow('include skills/triage/labels.md, which is no unit');
		expect(() => {
			checkModel(
				'claude',
				PLUGIN,
				modelOf([
					unitOf('skills/triage/SKILL.md', {
						members: [{ path: 'skills/triage/run.sh', part: 'body' }],
					}),
				]),
			);
		}).toThrow('splits skills/triage/run.sh');
	});
}); /** A unit at the skill and a unit at `labels.md`, which both claim a part of `labels.md`. */
function claiming(part: 'file' | 'body', other: 'file' | 'body') {
	return modelOf([
		unitOf('skills/triage/SKILL.md', { members: [{ path: 'skills/triage/labels.md', part }] }),
		unitOf('skills/triage/labels.md', {
			members: [{ path: 'skills/triage/labels.md', part: other }],
		}),
	]);
}

describe(surfaceDigest, () => {
	const SKILL_UNIT = unitOf('skills/triage/SKILL.md', {
		members: [
			{ path: 'skills/triage/SKILL.md', part: 'body' },
			{ path: 'skills/triage/run.sh', part: 'file' },
		],
	});

	test('covers every file that no unit claims, and the entry', () => {
		expect.assertions(3);

		const surface = surfaceDigest({ ...PLUGIN, model: modelOf([]) });

		expect(
			surfaceDigest({ ...edited('skills/triage/run.sh', 'exit 1'), model: modelOf([]) }),
		).not.toBe(surface);
		expect(surfaceDigest({ ...PLUGIN, entry: ENTRY, model: modelOf([]) })).not.toBe(surface);
		expect(surfaceDigest({ ...PLUGIN, model: modelOf([]) })).toBe(surface);
	});

	test('leaves out what a unit claims, and keeps the half of a file that it does not', () => {
		expect.assertions(3);

		const model = modelOf([SKILL_UNIT]);
		const surface = surfaceDigest({ ...PLUGIN, model });

		expect(
			surfaceDigest({
				...edited('skills/triage/SKILL.md', SKILL.replace('TRIAGED', 'DONE')),
				model,
			}),
		).toBe(surface);
		expect(surfaceDigest({ ...edited('skills/triage/run.sh', 'exit 1'), model })).toBe(surface);
		expect(
			surfaceDigest({
				...edited(
					'skills/triage/SKILL.md',
					SKILL.replace('Triage issues.', 'Triage bugs.'),
				),
				model,
			}),
		).not.toBe(surface);
	});

	test('is the full digest of a plugin that runs code', () => {
		expect.assertions(1);

		expect(
			surfaceDigest({ ...PLUGIN, model: { ...modelOf([SKILL_UNIT]), executes: true } }),
		).toBe(fullDigest(PLUGIN));
	});
});

describe(surfaceDigests, () => {
	test('gives every plugin of a set its full digest when any plugin of the set runs code', () => {
		expect.assertions(2);

		const model = modelOf([
			unitOf('skills/triage/SKILL.md', {
				members: [{ path: 'skills/triage/SKILL.md', part: 'body' }],
			}),
		]);
		const probe = { ...PLUGIN, model };
		const hooks = { ...PLUGIN, name: 'hooks', model: { ...modelOf([]), executes: true } };
		const digested = [
			{ ...probe, digests: pluginDigests(probe) },
			{ ...hooks, digests: pluginDigests(hooks) },
		];

		const alone = surfaceDigests(digested.slice(0, 1))
			.map(({ surface }) => surface)
			.toArray();
		const together = surfaceDigests(digested)
			.map(({ surface }) => surface)
			.toArray();

		expect(alone).toStrictEqual([surfaceDigest(probe)]);
		expect(together).toStrictEqual([fullDigest(PLUGIN), fullDigest(PLUGIN)]);
	});
});

describe(unitDigest, () => {
	test('covers only the members of the unit', () => {
		expect.assertions(3);

		const unit = unitOf('skills/triage/SKILL.md', {
			members: [{ path: 'skills/triage/SKILL.md', part: 'body' }],
		});
		const digest = unitDigest(PLUGIN, unit);

		expect(
			unitDigest(edited('skills/triage/SKILL.md', SKILL.replace('TRIAGED', 'DONE')), unit),
		).not.toBe(digest);
		expect(
			unitDigest(
				edited('skills/triage/SKILL.md', SKILL.replace('Triage issues.', 'Triage bugs.')),
				unit,
			),
		).toBe(digest);
		expect(unitDigest(edited('skills/triage/labels.md', 'Bug.'), unit)).toBe(digest);
	});
});

function edited(path: string, text: string) {
	return { ...PLUGIN, files: new Map([...PLUGIN.files, [path, encoder.encode(text)]]) };
}

describe(modelDigest, () => {
	test('does not depend on the order of units, names, members, includes, and roots', () => {
		expect.assertions(1);

		const a = unitOf('skills/a/SKILL.md', {
			names: ['p:a', 'p:alpha'],
			members: [
				{ path: 'skills/a/SKILL.md', part: 'body' },
				{ path: 'skills/a/run.sh', part: 'file' },
			],
			includes: ['skills/b/SKILL.md', 'skills/c/SKILL.md'],
		});
		const b = unitOf('skills/b/SKILL.md');
		const roots = [
			{ marker: '.codex/plugins/cache/ascendo/', path: 'probe/local/' },
			{ marker: '$CLAUDE_PLUGIN_ROOT', path: '' },
		];
		const reversed = {
			...a,
			names: a.names.toReversed(),
			members: a.members.toReversed(),
			includes: a.includes.toReversed(),
		};

		expect(modelDigest({ units: [a, b], executes: false, roots })).toBe(
			modelDigest({ units: [b, reversed], executes: false, roots: roots.toReversed() }),
		);
	});

	test('changes with the classification of the same files', () => {
		expect.assertions(3);

		const unit = unitOf('skills/a/SKILL.md', {
			members: [{ path: 'skills/a/SKILL.md', part: 'body' }],
		});
		const digest = modelDigest(modelOf([unit]));

		expect(modelDigest(modelOf([{ ...unit, executes: true }]))).not.toBe(digest);
		expect(
			modelDigest(
				modelOf([{ ...unit, members: [{ path: 'skills/a/SKILL.md', part: 'file' }] }]),
			),
		).not.toBe(digest);
		expect(modelDigest({ ...modelOf([unit]), executes: true })).not.toBe(digest);
	});
});

function unitOf(anchor: string, unit?: Partial<Unit>) {
	return {
		anchor,
		names: [],
		members: [],
		includes: [],
		executes: false,
		...unit,
	} satisfies Unit;
}

function modelOf(units: readonly Unit[]) {
	return { units, executes: false, roots: [] } satisfies PluginModel;
}

const ENTRY: JsonObject = { name: 'probe', source: './probe' };

const PLUGIN = pluginOf({
	'.claude-plugin/plugin.json': '{ "name": "probe" }',
	'skills/triage/SKILL.md': SKILL,
	'skills/triage/labels.md': '---\ndescription: Labels.\n---\nBug, feature.\n',
	'skills/triage/run.sh': 'exit 0',
});

function pluginOf(files: Readonly<Record<string, string>>) {
	return {
		name: 'probe',
		directory: 'probe',
		files: new Map(Object.entries(files).map(([path, text]) => [path, encoder.encode(text)])),
	} satisfies PluginFiles;
}
