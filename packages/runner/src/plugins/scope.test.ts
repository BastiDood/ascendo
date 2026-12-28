import type { Excerpt, Activation, PluginFiles } from '@ascendo/core/harness';
import type { JsonObject, SetRequired } from 'type-fest';
import { describe, expect, test } from 'vitest';

import type { ResolvedScope } from './reads/index.ts';
import {
	checkScope,
	dependenciesOf,
	hashFiles,
	pluginDigests,
	scopeDigest,
} from './scope/index.ts';
import { surfaceDigests } from './set.ts';

const encoder = new TextEncoder();

const NO_CODE = {
	closures: new Map<string, ReadonlySet<string>>(),
	programs: [],
	events: new Map<string, ReadonlySet<string>>(),
	resident: false,
};

const SKILL_FILE = 'skills/triage/SKILL.md';
const SKILL = '---\nname: triage\ndescription: Triage issues.\n---\n\nReply with TRIAGED.\n';

describe(checkScope, () => {
	test('accepts excerpts that split Markdown files and include an invoked excerpt', () => {
		expect.assertions(1);

		const scope = scopeOf(
			bodyOf('skills/triage/SKILL.md', {
				kind: 'agent',
				names: ['triage'],
				includes: ['body:skills/triage/labels.md'],
			}),
			bodyOf('skills/triage/labels.md', { names: ['labels'] }),
			{ path: 'skills/triage/labels.md', part: 'front' },
			{ path: 'skills/triage/run.sh', part: 'file' },
		);

		expect(() => {
			checkScope('claude', PLUGIN, scope);
		}).not.toThrow();
	});

	test('rejects an excerpt of no listed file and a split of a file that is no Markdown', () => {
		expect.assertions(2);

		expect(() => {
			checkScope('claude', PLUGIN, scopeOf({ path: 'skills/gone.md', part: 'file' }));
		}).toThrow('has an excerpt of skills/gone.md, which is no listed file.');
		expect(() => {
			checkScope('claude', PLUGIN, scopeOf({ path: 'skills/triage/run.sh', part: 'body' }));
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
				scopeOf(
					{ path: 'skills/triage/labels.md', part: other },
					{ path: 'skills/triage/labels.md', part },
				),
			);
		}).toThrow(`gives the ${part} of skills/triage/labels.md an excerpt beside its ${other}.`);
	});

	test('accepts a skill and an agent with one name', () => {
		expect.assertions(1);

		expect(() => {
			checkScope(
				'claude',
				PLUGIN,
				scopeOf(
					bodyOf('skills/triage/SKILL.md', { names: ['triage'] }),
					bodyOf('skills/triage/labels.md', { kind: 'agent', names: ['triage'] }),
				),
			);
		}).not.toThrow();
	});

	test('rejects a name of two excerpts of one kind and an include of no invoked excerpt', () => {
		expect.assertions(2);

		expect(() => {
			checkScope(
				'claude',
				PLUGIN,
				scopeOf(
					bodyOf('skills/triage/SKILL.md', { names: ['triage'] }),
					bodyOf('skills/triage/labels.md', { names: ['triage'] }),
				),
			);
		}).toThrow('gives two skill excerpts the name triage.');
		expect(() => {
			checkScope(
				'claude',
				PLUGIN,
				scopeOf(
					bodyOf('skills/triage/SKILL.md', {
						names: ['triage'],
						includes: ['file:skills/triage/run.sh'],
					}),
					{ path: 'skills/triage/run.sh', part: 'file' },
				),
			);
		}).toThrow('include file:skills/triage/run.sh, which the harness never loads.');
	});
});

describe('the surface digest', () => {
	const BODY = bodyOf(SKILL_FILE, { names: ['triage'] });
	const RULES = { path: 'rules/tone.md', part: 'file' } as const;

	test('covers every file that no excerpt lists and the entry', () => {
		expect.assertions(3);
		const surface = surfaceOf(PLUGIN, scopeOf());
		expect(surfaceOf(edited('skills/triage/run.sh', 'exit 1'), scopeOf())).not.toBe(surface);
		expect(surfaceOf({ ...PLUGIN, entry: ENTRY }, scopeOf())).not.toBe(surface);
		expect(surfaceOf(PLUGIN, scopeOf())).toBe(surface);
	});

	test('leaves out what a skill loads on demand and keeps its front matter', () => {
		expect.assertions(3);
		const scope = scopeOf(BODY, { path: 'skills/triage/run.sh', part: 'file' });
		const surface = surfaceOf(PLUGIN, scope);
		const body = edited(SKILL_FILE, SKILL.replace('TRIAGED', 'DONE'));
		const front = edited(SKILL_FILE, SKILL.replace('Triage issues.', 'Triage bugs.'));
		expect(surfaceOf(body, scope)).toBe(surface);
		expect(surfaceOf(edited('skills/triage/run.sh', 'exit 1'), scope)).toBe(surface);
		expect(surfaceOf(front, scope)).not.toBe(surface);
	});

	test('leaves out an on-demand file outside every skill', () => {
		expect.assertions(1);
		const scope = scopeOf(BODY, RULES);
		expect(surfaceOf(edited(RULES.path, 'Be kind.'), scope)).toBe(surfaceOf(PLUGIN, scope));
	});

	test('covers a surface excerpt that the scope lists for its activation', () => {
		expect.assertions(1);
		const scope = scopeOf({
			...BODY,
			activation: { ...BODY.activation, surface: true },
		});
		const body = edited(SKILL_FILE, SKILL.replace('TRIAGED', 'DONE'));
		expect(surfaceOf(body, scope)).not.toBe(surfaceOf(PLUGIN, scope));
	});
});

test('excludes installation data from the Plugin Scope digest', () => {
	expect.assertions(1);

	const scope = scopeOf();
	const installed = { ...scope, installation: { manifest: 'prepared' } };
	expect(shapeOf(installed)).toBe(shapeOf(scope));
});

describe(surfaceDigests, () => {
	test('gives every plugin of a set its full digest when any plugin of the set is opaque', () => {
		expect.assertions(2);

		const scope = scopeOf(bodyOf('skills/triage/SKILL.md', { names: ['triage'] }));
		const digested = [
			digestsOf(PLUGIN, scope),
			digestsOf(PLUGIN, { ...scopeOf(), code: null }),
		];

		const alone = surfaceDigests(digested.slice(0, 1))
			.map(({ link }) => link.surface)
			.toArray();
		const together = surfaceDigests(digested)
			.map(({ link }) => link.surface)
			.toArray();

		const { full } = hashFiles(PLUGIN);
		expect(alone).toStrictEqual([surfaceOf(PLUGIN, scope)]);
		expect(together).toStrictEqual([full, full]);
	});
});

function surfaceOf(plugin: PluginFiles, scope: ResolvedScope) {
	const { surface } = digestsOf(plugin, scope);
	return surface;
}

describe(dependenciesOf, () => {
	const SCRIPT = { path: 'skills/triage/run.sh', part: 'file' } as const;
	const TRIAGE = bodyOf(SKILL_FILE, { names: ['triage'] });

	test('an edit of one file changes only its own dependency', () => {
		expect.assertions(2);
		const scope = scopeOf(TRIAGE, SCRIPT, { path: 'rules/tone.md', part: 'file' });
		const { dependencies: before } = digestsOf(PLUGIN, scope);
		const { dependencies: script } = digestsOf(edited(SCRIPT.path, ''), scope);
		const { dependencies: shared } = digestsOf(edited('rules/tone.md', ''), scope);
		expect(changedIn(before, script)).toStrictEqual([`probe:file:${SCRIPT.path}`]);
		expect(changedIn(before, shared)).toStrictEqual(['probe:file:rules/tone.md']);
	});

	test('a new file changes nothing that a session could have read', () => {
		expect.assertions(3);
		const path = 'skills/triage/refs/tone.md';
		const { dependencies: before, surface, scope } = digestsOf(PLUGIN, scopeOf(TRIAGE));
		const { dependencies: after, ...others } = digestsOf(
			edited(path, 'Be kind.'),
			scopeOf(TRIAGE, { path, part: 'file' }),
		);
		expect(changedIn(before, after)).toStrictEqual([`probe:file:${path}`]);
		expect(others.surface).toBe(surface);
		expect(others.scope).toBe(scope);
	});

	test('a new file whose name starts with that of another one changes the other one too', () => {
		expect.assertions(1);
		const path = `${SCRIPT.path}.orig`;
		const { dependencies: before } = digestsOf(PLUGIN, scopeOf(SCRIPT));
		const { dependencies: after } = digestsOf(
			edited(path, ''),
			scopeOf(SCRIPT, { path, part: 'file' }),
		);
		// `cat run.sh*` reads both of them.
		expect(changedIn(before, after)).toStrictEqual([
			`probe:file:${SCRIPT.path}`,
			`probe:file:${path}`,
		]);
	});

	test('whoever loads an agent also loads each skill that it includes and that is on demand', () => {
		expect.assertions(1);
		const agent = bodyOf('agents/reviewer.md', {
			kind: 'agent',
			names: ['reviewer'],
			includes: ['body:skills/triage/SKILL.md', 'body:skills/auto/SKILL.md'],
		});
		const surfaced = bodyOf('skills/auto/SKILL.md', { names: ['auto'], surface: true });
		const { byExcerpt } = dependenciesOf('probe', scopeOf(TRIAGE, surfaced, agent));
		expect(byExcerpt.get('probe:body:agents/reviewer.md')).toStrictEqual({
			kind: 'agent',
			name: 'reviewer',
			dependencies: new Set([
				'probe:body:agents/reviewer.md',
				'probe:body:skills/triage/SKILL.md',
			]),
			executes: false,
		});
	});
});

function digestsOf(plugin: PluginFiles, scope: ResolvedScope) {
	const { name } = plugin;
	return pluginDigests(name, hashFiles(plugin), scope, dependenciesOf(name, scope));
}

function edited(path: string, text: string) {
	return { ...PLUGIN, files: new Map([...PLUGIN.files, [path, encoder.encode(text)]]) };
}

/** The dependencies whose digest differs between two digestings. */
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
		const c = bodyOf('skills/c/SKILL.md', { names: ['c'] });
		const roots = [
			{ marker: '.codex/plugins/cache/ascendo/', path: 'probe/local/' },
			{ marker: '$CLAUDE_PLUGIN_ROOT', path: '' },
		];
		const reads = new Map([
			['scripts/a.py', new Set(['skills/a/run.py', 'skills/b/x.json'])],
			['scripts/b.py', new Set(['scripts/b.py'])],
		]);
		const reversed = {
			...a,
			activation: {
				...a.activation,
				names: ['alpha', 'a'] as const,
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
			shapeOf({
				...scopeOf(a, b, c),
				roots,
				code: { ...NO_CODE, closures: reads, events: reads },
			}),
		).toBe(
			shapeOf({
				...scopeOf(c, b, reversed),
				roots: roots.toReversed(),
				code: { ...NO_CODE, closures: reordered, events: reordered },
			}),
		);
	});

	test('covers the on-demand files that a declared program reads', () => {
		expect.assertions(2);
		const files = ['a.json', 'b.json'].map(path => ({ path, part: 'file' }) as const);
		const digest = reading('a.json');
		// The surface digest covers any other file.
		expect(reading('a.json', 'README.md')).toBe(digest);
		expect(reading('a.json', 'b.json')).not.toBe(digest);

		function reading(...paths: readonly string[]) {
			const closures = new Map([['bin/check', new Set(paths)]]);
			return shapeOf({ ...scopeOf(...files), code: { ...NO_CODE, closures } });
		}
	});

	test('changes with the classification of the same files and with the declared reads', () => {
		expect.assertions(8);

		const skill = bodyOf('skills/a/SKILL.md', { names: ['a'] });
		const digest = shapeOf(scopeOf(skill));

		expect(
			shapeOf(scopeOf({ ...skill, activation: { ...skill.activation, executes: true } })),
		).not.toBe(digest);
		expect(
			shapeOf(scopeOf({ ...skill, activation: { ...skill.activation, kind: 'agent' } })),
		).not.toBe(digest);
		expect(shapeOf(scopeOf({ path: 'skills/a/SKILL.md', part: 'file' }))).not.toBe(digest);
		expect(
			shapeOf(scopeOf({ ...skill, activation: { ...skill.activation, surface: true } })),
		).not.toBe(digest);
		expect(shapeOf({ ...scopeOf(skill), code: null })).not.toBe(digest);
		expect(
			shapeOf({
				...scopeOf(skill),
				code: { ...NO_CODE, events: new Map([['Stop', new Set(['run.sh'])]]) },
			}),
		).not.toBe(digest);
		expect(
			shapeOf({ ...scopeOf(skill), code: { ...NO_CODE, programs: ['bin/orders'] } }),
		).not.toBe(digest);
		expect(
			shapeOf({
				...scopeOf(skill),
				code: { ...NO_CODE, closures: new Map([['run.sh', new Set(['run.sh'])]]) },
			}),
		).not.toBe(digest);
	});
});

function shapeOf(scope: ResolvedScope) {
	return scopeDigest(scope, dependenciesOf(PLUGIN.name, scope));
}

function bodyOf(
	path: string,
	{
		kind = 'skill',
		names,
		includes = [],
		executes = false,
		surface = false,
		...skill
	}: SetRequired<Partial<Activation>, 'names'>,
) {
	return {
		path,
		part: 'body',
		activation: { kind, names, includes, executes, surface, ...skill },
	} satisfies Excerpt;
}

function scopeOf(...excerpts: readonly Excerpt[]) {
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
	'rules/tone.md': 'Be brief.',
});

function pluginOf(files: Readonly<Record<string, string>>) {
	return {
		name: 'probe',
		directory: 'probe',
		files: new Map(Object.entries(files).map(([path, text]) => [path, encoder.encode(text)])),
	} satisfies PluginFiles;
}
