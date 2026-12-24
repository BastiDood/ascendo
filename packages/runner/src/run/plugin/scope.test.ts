import type { Excerpt, Activation, PluginFiles } from '@ascendo/core/harness';
import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { ResolvedScope } from './reads/index.ts';
import { checkScope, fullDigest, pluginDigests, scopeDigest, type ScopedPlugin } from './scope.ts';
import { surfaceDigests } from './set.ts';

const encoder = new TextEncoder();

const NO_CODE = {
	closures: new Map<string, ReadonlySet<string>>(),
	programs: [],
	events: new Map<string, ReadonlySet<string>>(),
	resident: false,
};

const SKILL = '---\nname: triage\ndescription: Triage issues.\n---\n\nReply with TRIAGED.\n';

describe(checkScope, () => {
	test('accepts excerpts that split Markdown files and include an invoked excerpt', () => {
		expect.assertions(1);

		const scope = scopeOf([
			bodyOf('skills/triage/SKILL.md', {
				kind: 'agent',
				names: ['triage'],
				includes: ['body:skills/triage/labels.md'],
			}),
			bodyOf('skills/triage/labels.md', { names: ['labels'] }),
			{ path: 'skills/triage/labels.md', part: 'front' },
			{ path: 'skills/triage/run.sh', part: 'file' },
		]);

		expect(() => {
			checkScope('claude', PLUGIN, scope);
		}).not.toThrow();
	});

	test('rejects an excerpt of no listed file and a split of a file that is no Markdown', () => {
		expect.assertions(2);

		expect(() => {
			checkScope('claude', PLUGIN, scopeOf([{ path: 'skills/gone.md', part: 'file' }]));
		}).toThrow('has an excerpt of skills/gone.md, which is no listed file.');
		expect(() => {
			checkScope('claude', PLUGIN, scopeOf([{ path: 'skills/triage/run.sh', part: 'body' }]));
		}).toThrow('splits skills/triage/run.sh');
	});

	test.for([
		['body', 'body'],
		['file', 'body'],
		['front', 'file'],
	] as const)('rejects the %s of a file beside its %s', ([part, other]) => {
		expect.assertions(1);

		expect(() => {
			checkScope(
				'claude',
				PLUGIN,
				scopeOf([
					{ path: 'skills/triage/labels.md', part: other },
					{ path: 'skills/triage/labels.md', part },
				]),
			);
		}).toThrow(`gives the ${part} of skills/triage/labels.md an excerpt beside its ${other}.`);
	});

	test('accepts a skill and an agent with one name', () => {
		expect.assertions(1);

		expect(() => {
			checkScope(
				'claude',
				PLUGIN,
				scopeOf([
					bodyOf('skills/triage/SKILL.md', { names: ['triage'] }),
					bodyOf('skills/triage/labels.md', { kind: 'agent', names: ['triage'] }),
				]),
			);
		}).not.toThrow();
	});

	test('rejects a name of two excerpts of one kind and an include of no invoked excerpt', () => {
		expect.assertions(2);

		expect(() => {
			checkScope(
				'claude',
				PLUGIN,
				scopeOf([
					bodyOf('skills/triage/SKILL.md', { names: ['triage'] }),
					bodyOf('skills/triage/labels.md', { names: ['triage'] }),
				]),
			);
		}).toThrow('gives two skill excerpts the name triage.');
		expect(() => {
			checkScope(
				'claude',
				PLUGIN,
				scopeOf([
					bodyOf('skills/triage/SKILL.md', {
						names: ['triage'],
						includes: ['file:skills/triage/run.sh'],
					}),
					{ path: 'skills/triage/run.sh', part: 'file' },
				]),
			);
		}).toThrow('include file:skills/triage/run.sh, which the harness never loads.');
	});
});

describe(surfaceDigest, () => {
	const SKILL_BODY = bodyOf('skills/triage/SKILL.md', { names: ['triage'] });

	test('covers every file that no excerpt lists and the entry', () => {
		expect.assertions(3);

		const surface = surfaceDigest({ ...PLUGIN, scope: scopeOf([]) });

		expect(
			surfaceDigest({ ...edited('skills/triage/run.sh', 'exit 1'), scope: scopeOf([]) }),
		).not.toBe(surface);
		expect(surfaceDigest({ ...PLUGIN, entry: ENTRY, scope: scopeOf([]) })).not.toBe(surface);
		expect(surfaceDigest({ ...PLUGIN, scope: scopeOf([]) })).toBe(surface);
	});

	test('leaves out what an excerpt lists and keeps the half of a file that it does not', () => {
		expect.assertions(3);

		const scope = scopeOf([SKILL_BODY, { path: 'skills/triage/run.sh', part: 'file' }]);
		const surface = surfaceDigest({ ...PLUGIN, scope });

		expect(
			surfaceDigest({
				...edited('skills/triage/SKILL.md', SKILL.replace('TRIAGED', 'DONE')),
				scope,
			}),
		).toBe(surface);
		expect(surfaceDigest({ ...edited('skills/triage/run.sh', 'exit 1'), scope })).toBe(surface);
		expect(
			surfaceDigest({
				...edited(
					'skills/triage/SKILL.md',
					SKILL.replace('Triage issues.', 'Triage bugs.'),
				),
				scope,
			}),
		).not.toBe(surface);
	});

	test('covers a surface excerpt that the scope lists for its activation', () => {
		expect.assertions(1);

		const scope = scopeOf([
			{ ...SKILL_BODY, activation: { ...SKILL_BODY.activation, surface: true } },
		]);

		expect(
			surfaceDigest({
				...edited('skills/triage/SKILL.md', SKILL.replace('TRIAGED', 'DONE')),
				scope,
			}),
		).not.toBe(surfaceDigest({ ...PLUGIN, scope }));
	});
});

test('excludes installation data from the Plugin Scope digest', () => {
	expect.assertions(1);

	const scope = scopeOf([]);
	const installed = { ...scope, installation: { manifest: 'prepared' } };
	expect(scopeDigest(installed)).toBe(scopeDigest(scope));
});

describe(surfaceDigests, () => {
	test('gives every plugin of a set its full digest when any plugin of the set is opaque', () => {
		expect.assertions(2);

		const scope = scopeOf([bodyOf('skills/triage/SKILL.md', { names: ['triage'] })]);
		const probe = { ...PLUGIN, scope };
		const hooks = {
			...PLUGIN,
			name: 'hooks',
			scope: { ...scopeOf([]), code: null },
		} as const;
		const digested = [
			pluginDigests(probe, fullDigest(probe)),
			pluginDigests(hooks, fullDigest(hooks)),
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

function surfaceDigest(plugin: ScopedPlugin) {
	const { surface } = pluginDigests(plugin, fullDigest(plugin));
	return surface;
}

describe(pluginDigests, () => {
	const scope = scopeOf([
		bodyOf('skills/triage/SKILL.md', { names: ['triage'] }),
		{ path: 'skills/triage/run.sh', part: 'file' },
	]);

	test('changes only the digest of the edited excerpt', () => {
		expect.assertions(3);

		const digests = excerptsOf(PLUGIN);
		const body = excerptsOf(edited('skills/triage/SKILL.md', SKILL.replace('TRIAGED', 'DONE')));
		const front = excerptsOf(
			edited('skills/triage/SKILL.md', SKILL.replace('Triage issues.', 'Triage bugs.')),
		);
		const script = excerptsOf(edited('skills/triage/run.sh', ''));

		expect(changedIn(digests, body)).toStrictEqual(['probe:body:skills/triage/SKILL.md']);
		expect(front).toStrictEqual(digests);
		expect(changedIn(digests, script)).toStrictEqual(['probe:file:skills/triage/run.sh']);
	});

	function excerptsOf(plugin: PluginFiles) {
		const { excerpts } = pluginDigests({ ...plugin, scope }, fullDigest(plugin));
		return excerpts;
	}
});

function edited(path: string, text: string) {
	return { ...PLUGIN, files: new Map([...PLUGIN.files, [path, encoder.encode(text)]]) };
}

/** The excerpts whose digest differs between two digestings. */
function changedIn(before: ReadonlyMap<string, string>, after: ReadonlyMap<string, string>) {
	return after
		.entries()
		.filter(([id, digest]) => before.get(id) !== digest)
		.map(([id]) => id)
		.toArray();
}

describe(scopeDigest, () => {
	test('does not depend on the order of excerpts, names, includes, roots, and reads', () => {
		expect.assertions(1);

		const a = bodyOf('skills/a/SKILL.md', {
			names: ['a', 'alpha'],
			includes: ['body:skills/b/SKILL.md', 'body:skills/c/SKILL.md'],
		});
		const b = bodyOf('skills/b/SKILL.md', { names: ['b'] });
		const roots = [
			{ marker: '.codex/plugins/cache/ascendo/', path: 'probe/local/' },
			{ marker: '$CLAUDE_PLUGIN_ROOT', path: '' },
		];
		const reads = new Map([
			['scripts/a.py', new Set(['scripts/a.py', 'data/x.json'])],
			['scripts/b.py', new Set(['scripts/b.py'])],
		]);
		const reversed = {
			...a,
			activation: {
				...a.activation,
				names: a.activation.names.toReversed(),
				includes: a.activation.includes.toReversed(),
			},
		};

		const reordered = new Map(
			reads
				.entries()
				.toArray()
				.toReversed()
				.map(([file, reached]) => [file, new Set(reached.values().toArray().toReversed())]),
		);

		expect(
			scopeDigest({
				...scopeOf([a, b]),
				roots,
				code: { ...NO_CODE, closures: reads, events: reads },
			}),
		).toBe(
			scopeDigest({
				...scopeOf([b, reversed]),
				roots: roots.toReversed(),
				code: { ...NO_CODE, closures: reordered, events: reordered },
			}),
		);
	});

	test('changes with the classification of the same files and with the declared reads', () => {
		expect.assertions(8);

		const skill = bodyOf('skills/a/SKILL.md', { names: ['a'] });
		const digest = scopeDigest(scopeOf([skill]));

		expect(
			scopeDigest(
				scopeOf([{ ...skill, activation: { ...skill.activation, executes: true } }]),
			),
		).not.toBe(digest);
		expect(
			scopeDigest(
				scopeOf([{ ...skill, activation: { ...skill.activation, kind: 'agent' } }]),
			),
		).not.toBe(digest);
		expect(scopeDigest(scopeOf([{ path: 'skills/a/SKILL.md', part: 'file' }]))).not.toBe(
			digest,
		);
		expect(
			scopeDigest(
				scopeOf([{ ...skill, activation: { ...skill.activation, surface: true } }]),
			),
		).not.toBe(digest);
		expect(scopeDigest({ ...scopeOf([skill]), code: null })).not.toBe(digest);
		expect(
			scopeDigest({
				...scopeOf([skill]),
				code: { ...NO_CODE, events: new Map([['Stop', new Set(['run.sh'])]]) },
			}),
		).not.toBe(digest);
		expect(
			scopeDigest({ ...scopeOf([skill]), code: { ...NO_CODE, programs: ['bin/orders'] } }),
		).not.toBe(digest);
		expect(
			scopeDigest({
				...scopeOf([skill]),
				code: { ...NO_CODE, closures: new Map([['run.sh', new Set(['run.sh'])]]) },
			}),
		).not.toBe(digest);
	});
});

function bodyOf(
	path: string,
	{
		kind = 'skill',
		names = [],
		includes = [],
		executes = false,
		surface = false,
	}: Partial<Activation>,
) {
	return {
		path,
		part: 'body',
		activation: { kind, names, includes, executes, surface },
	} satisfies Excerpt;
}

function scopeOf(excerpts: readonly Excerpt[]) {
	return {
		excerpts,
		roots: [],
		code: NO_CODE,
	} satisfies ResolvedScope;
}

const ENTRY: JsonObject = { name: 'probe', source: './probe' };

const PLUGIN = pluginOf({
	// The digests hash the manifest bytes. Nothing here parses them.
	'.claude-plugin/plugin.json': '{}',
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
