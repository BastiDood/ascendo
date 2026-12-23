import { mkdir, mkdtempDisposable, symlink, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { GradeContext, Grader, TurnAssertion } from '@ascendo/core';
import {
	and,
	assertion,
	fail,
	file,
	files,
	measured,
	metric,
	not,
	or,
	pass,
	reply,
	threshold,
	unavailable,
	type Assertion,
} from '@ascendo/core/presets';
import { expect, expectTypeOf, test } from 'vitest';
import { z } from 'zod';

import { createTrace } from './trace/index.ts';
import { workspaceOf } from './workspace.ts';

const WORLD = { kind: 'world', world: [], digest: 'start' } as const;
const CONTEXT = {
	runtime: 'claude',
	trace: createTrace({ session: { errors: [] }, transcript: [], agents: [], gaps: [] }),
	workspace: workspaceOf(WORLD, 'unused', []),
	db: {},
} satisfies GradeContext;

const YES = assertion(() => pass('Yes'));
const NO = assertion(() => fail('No'));
const UNKNOWN = assertion(() => unavailable('Missing evidence'));
const ERROR = assertion(() => {
	throw new Error('Unexpected');
});

const HALF = metric(() => measured(0.5, 'Half'));

test('negative counts and inverted ranges fail at construction', () => {
	expect.assertions(2);
	expect(() => files.created.times(-1)).toThrow('times');
	expect(() => files.created.times({ min: 2, max: 1 })).toThrow('max');
});

test('only complete checks can grade a Case or guard a Turn', () => {
	expect.assertions(0);
	expectTypeOf(file('a')).not.toExtend<Grader['check']>();
	expectTypeOf(files.changed).not.toExtend<Assertion>();
	expectTypeOf(HALF).not.toExtend<TurnAssertion['check']>();
	expectTypeOf(threshold(HALF, 0.5)).toExtend<TurnAssertion['check']>();
});

test('empty groups use their identities and missing Evidence alone cannot decide a group', async () => {
	expect.assertions(4);
	await expect(and().evaluate(CONTEXT)).resolves.toMatchObject({ value: true });
	await expect(or().evaluate(CONTEXT)).resolves.toMatchObject({ value: false });
	await expect(and(UNKNOWN, YES).evaluate(CONTEXT)).resolves.toMatchObject({ value: null });
	await expect(or(UNKNOWN, NO).evaluate(CONTEXT)).resolves.toMatchObject({ value: null });
});

test('conjunctions summarize success and preserve decisive explanations', async () => {
	expect.assertions(5);
	await expect(and(YES, not(NO)).evaluate(CONTEXT)).resolves.toStrictEqual(
		pass('All 2 checks passed.'),
	);
	await expect(and(YES).evaluate(CONTEXT)).resolves.toStrictEqual(pass('Yes'));
	await expect(and(YES, NO, ERROR).evaluate(CONTEXT)).resolves.toStrictEqual(fail('No'));
	await expect(and(UNKNOWN, UNKNOWN).evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Missing evidence\nMissing evidence'),
	);
	await expect(or(NO, NO).evaluate(CONTEXT)).resolves.toStrictEqual(fail('No\nNo'));
});

test('nested combinators summarize success and retain failure details', async () => {
	expect.assertions(4);
	await expect(or(YES, ERROR).evaluate(CONTEXT)).resolves.toStrictEqual(
		pass('Alternative 1 passed.'),
	);
	await expect(not(or(NO, NO)).evaluate(CONTEXT)).resolves.toStrictEqual(
		pass('The excluded check did not pass.'),
	);
	await expect(not(YES).evaluate(CONTEXT)).resolves.toStrictEqual(
		fail('The excluded check passed.\nYes'),
	);
	await expect(not(UNKNOWN).evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Missing evidence'),
	);
});

test('an asynchronous alternative replaces earlier failures with missing Evidence', async () => {
	expect.assertions(1);
	const delayed = assertion(async () => await Promise.resolve(unavailable('Pending')));
	const check = or(NO, delayed, NO, UNKNOWN);
	await expect(check.evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Pending\nMissing evidence'),
	);
});

test('async combinators stop only on decisive Evidence', async () => {
	expect.assertions(4);
	const missing = assertion(async () => await Promise.resolve(unavailable('Missing')));
	await expect(and(missing, NO, ERROR).evaluate(CONTEXT)).resolves.toMatchObject({
		value: false,
	});
	await expect(or(NO, missing, and(YES, YES), ERROR).evaluate(CONTEXT)).resolves.toStrictEqual(
		pass('Alternative 3 passed.'),
	);
	await expect(and(YES, missing).evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Missing'),
	);
	await expect(or(missing, ERROR).evaluate(CONTEXT)).rejects.toThrow('Unexpected');
});

test('threshold is inclusive and never resolves a missing measurement', async () => {
	expect.assertions(6);
	await expect(threshold(HALF, 0.5).evaluate(CONTEXT)).resolves.toStrictEqual(
		pass('Measured `0.5`. Required at least `0.5`.'),
	);
	await expect(threshold(HALF, 0.51).evaluate(CONTEXT)).resolves.toStrictEqual(
		fail('Measured `0.5`. Required at least `0.51`.\nHalf'),
	);
	const missing = metric(async () => await Promise.resolve(unavailable('Missing')));
	await expect(threshold(missing, 0).evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Missing'),
	);
	expect(() => threshold(HALF, Number.NaN)).toThrow('threshold');
	expect(() => measured(1.01, 'Too large')).toThrow('score');
	const negative = metric(() => ({ value: -1, rationale: 'Negative' }));
	const invalid = threshold(negative, 0);
	await expect(invalid.evaluate(CONTEXT)).rejects.toThrow('Metric');
});

test('a missing reply cannot prove omission', async () => {
	expect.assertions(6);
	const empty = { ...CONTEXT, trace: { ...CONTEXT.trace, reply: '' } };
	const multiline = { ...CONTEXT, trace: { ...CONTEXT.trace, reply: '[a.*]\nB' } };
	expect(reply.exists.evaluate(CONTEXT)).toMatchObject({ value: false });
	await expect(not(reply.contains('[a.*]')).evaluate(CONTEXT)).resolves.toMatchObject({
		value: null,
	});
	await expect(and(reply.exists, reply.equals('')).evaluate(empty)).resolves.toMatchObject({
		value: true,
	});
	await expect(reply.contains('[a.*]\nB').evaluate(multiline)).resolves.toMatchObject({
		value: true,
	});

	const pattern = /^\[a/gu;
	pattern.lastIndex = 2;
	await expect(
		and(reply.matches(pattern), reply.matches(pattern)).evaluate(multiline),
	).resolves.toMatchObject({
		value: true,
	});
	await expect(
		reply.satisfies(z.string().endsWith('X')).evaluate(multiline),
	).resolves.toMatchObject({ value: false });
});

test('an empty initial Workspace and start cannot supply file contents', async () => {
	expect.assertions(2);
	const { initial, start } = file('plan.md');
	await expect(or(initial.exists, start.exists).evaluate(CONTEXT)).resolves.toMatchObject({
		value: false,
	});
	await expect(
		or(not(initial.equals('')), not(start.contains('x'))).evaluate(CONTEXT),
	).resolves.toMatchObject({ value: null });
});

test('workspace views respect exact names, file types, and containment', async () => {
	expect.assertions(12);
	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const root = join(temp.path, 'workspace');
	await mkdir(root);
	await writeFile(join(root, 'Case'), '[a.*]\r\nB');
	await writeFile(join(root, 'invalid'), Uint8Array.of(255));
	await writeFile(join(root, 'binary'), Uint8Array.of(0));
	await writeFile(join(temp.path, 'outside'), 'secret');
	await symlink(temp.path, join(root, 'link'), 'junction');
	const ctx = { ...CONTEXT, workspace: workspaceOf(WORLD, root, []) };
	const { end: exact } = file('Case');
	await expect(
		and(exact.exists, exact.contains('[a.*]\r\nB'), not(exact.contains('draft'))).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	await Promise.all(
		['case', 'link', 'link/outside', 'Case/file'].map(async path => {
			const { end } = file(path);
			await expect(end.exists.evaluate(ctx)).resolves.toMatchObject({ value: false });
		}),
	);

	await Promise.all(
		['absent', 'invalid', 'binary'].map(async path => {
			const { end } = file(path);
			await expect(not(end.contains('x')).evaluate(ctx)).resolves.toMatchObject({
				value: null,
			});
		}),
	);

	for (const path of ['../outside', '/file', String.raw`a\b`, 'C:relative']) {
		expect(() => file(path)).toThrow('relative');
	}
});

test('an I/O error propagates through negation and leaves the Workspace readable on retry', async () => {
	expect.assertions(2);
	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const root = join(temp.path, 'lost');
	const ctx = {
		...CONTEXT,
		workspace: workspaceOf(WORLD, root, []),
	};
	const { end } = file('a');
	await expect(not(end.contains('x')).evaluate(ctx)).rejects.toMatchObject({
		code: 'ENOENT',
	});

	await mkdir(root);
	await writeFile(join(root, 'a'), 'x');
	await expect(end.contains('x').evaluate(ctx)).resolves.toMatchObject({ value: true });
});
