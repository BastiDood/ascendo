import type { PluginScope, StartCommand } from '@ascendo/core/harness';
import { describe, expect, test } from 'vitest';

import type { DeclaredReads } from './closures.ts';
import { resolveScopes } from './index.ts';

const ROOT = '$PLUGIN_ROOT';
const HOOKS = 'hooks/hooks.json';
const GUARD = 'hooks/guard.py';
const ORDERS = 'bin/orders.cmd';
const RULES = 'rules/tone.md';
const PATHS = [ORDERS, GUARD, HOOKS, RULES];
const READS = new Map([[GUARD, [RULES]]]);

describe(resolveScopes, () => {
	test('preserves the identity of installation data in both resolution paths', () => {
		expect.assertions(2);

		const installation = { manifest: 'prepared' };
		const scope = { ...scopeOf([]), installation };
		const implicit = resolved(scope);
		const declared = resolved(scope, READS);
		expect(implicit?.installation).toBe(installation);
		expect(declared?.installation).toBe(installation);
	});

	test('makes a plugin without a declaration opaque only when it starts code', () => {
		expect.assertions(3);

		const hook = { source: HOOKS, texts: ['npx prettier'], event: 'Stop' };
		expect(resolved(scopeOf([]))).toMatchObject({ code: { resident: false } });
		expect(resolved(scopeOf([hook]))).toMatchObject({ code: null });
		expect(resolved(scopeOf([], [ORDERS]))).toMatchObject({ code: null });
	});

	test('gives each event what its commands read and keeps it on demand', () => {
		expect.assertions(1);

		const commands = [
			{ source: HOOKS, texts: [`python3 "${ROOT}/${GUARD}" shell`], event: 'Stop' },
			{ source: HOOKS, texts: ['npx', 'prettier', '../src'], event: 'PreToolUse' },
			{ source: HOOKS, texts: ['cat', `${ROOT}/${RULES}`], event: 'SessionStart' },
		];
		const scope = scopeOf(commands);
		expect(resolved(scope, READS)).toStrictEqual({
			excerpts: scope.excerpts,
			roots: scope.roots,
			code: {
				closures: new Map([[GUARD, new Set([GUARD, RULES])]]),
				programs: [],
				resident: false,
				events: new Map([
					['Stop', new Set([GUARD, RULES])],
					['PreToolUse', new Set<string>()],
					['SessionStart', new Set([RULES])],
				]),
			},
		});
	});

	test('keeps what code without an event reads in every session', () => {
		expect.assertions(1);

		const scope = scopeOf([{ source: HOOKS, texts: [`${ROOT}/${GUARD}`] }]);
		expect(resolved(scope, READS)).toMatchObject({
			excerpts: [
				{ path: ORDERS, part: 'file' },
				{ path: HOOKS, part: 'file' },
			],
			code: { resident: true },
		});
	});

	test('applies the entry of a hook file to each of its commands', () => {
		expect.assertions(1);

		const scope = scopeOf([{ source: HOOKS, texts: ['npx some-tool'], event: 'Stop' }]);
		const reads = new Map([[HOOKS, [RULES]]]);
		expect(resolved(scope, reads)).toMatchObject({
			code: { events: new Map([['Stop', new Set([HOOKS, RULES])]]) },
		});
	});

	test.for([
		['a program that a command names', { texts: [`${ROOT}/${GUARD}`] }, GUARD],
		['a program by its name', { texts: ['orders lookup'] }, ORDERS],
		['a command that names only the root', { texts: [`cd ${ROOT} && python3 x.py`] }, HOOKS],
		['a value that climbs beside the root', { texts: [`${ROOT}/${RULES}`, '../x'] }, HOOKS],
		['code that no text describes', { texts: null }, HOOKS],
	] as const)('needs an entry for %s', ([, command, file]) => {
		expect.assertions(1);

		const scope = scopeOf([{ ...command, source: HOOKS }], [ORDERS]);
		const others = [GUARD, HOOKS, ORDERS].values().filter(program => program !== file);
		const reads = new Map(others.map(program => [program, []]));
		expect(() => resolved(scope, reads)).toThrow(`\n- \`${file}\`: `);
	});

	test('rejects hidden code of the marketplace entry', () => {
		expect.assertions(1);

		expect(() => resolved(scopeOf([{ texts: null }]), READS)).toThrow(
			'Move the code into a plugin file or remove this plugin from `dangerouslyDeclaredReads`.',
		);
	});
});

/** The scope of one harness. */
function resolved(scope: PluginScope, declared?: DeclaredReads) {
	const files = new Map(PATHS.map(path => [path, new Uint8Array()]));
	return resolveScopes({ name: 'probe', files }, new Map([['claude', scope]]), declared).get(
		'claude',
	);
}

function scopeOf(commands: readonly StartCommand[], programs: readonly string[] = []) {
	return {
		excerpts: PATHS.map(path => ({ path, part: 'file' })),
		startup: { commands, programs },
		roots: [{ marker: ROOT, path: '' }],
	} satisfies PluginScope;
}
