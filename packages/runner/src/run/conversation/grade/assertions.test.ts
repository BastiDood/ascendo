import { mkdir, symlink, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import type { Database, EvidenceSource, GradeContext, Grader, Workspace } from '@ascendo/core';
import {
	and,
	assertion,
	database,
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
	trace,
	unavailable,
	type Assertion,
	type ParsedSelection,
} from '@ascendo/core/presets';
import { textContent } from '@ascendo/core/presets/marked';
import { expect, expectTypeOf, test, vi } from 'vitest';
import { z } from 'zod';

import { createTrace } from './trace/index.ts';
import { PlannedView } from './workspace.ts';
import { WorkspacePlan } from './workspaces/index.ts';

const CONTEXT = {
	runtime: 'claude',
	trace: createTrace({ session: { errors: [] }, transcript: [], agents: [], gaps: [] }),
	workspace: workspaceOf(WorkspacePlan.EMPTY),
	db: new Map<string, Database>(),
} satisfies GradeContext;

const YES = assertion({}, () => pass('Yes'));
const NO = assertion({}, () => fail('No'));
const UNKNOWN = assertion({}, () => unavailable('Missing evidence'));
const FAILURE = new Error('Unexpected');
const ERROR = assertion({}, () => {
	throw FAILURE;
});

const HALF = metric({}, () => measured(0.5, 'Half'));

test('negative counts and inverted ranges fail at construction', () => {
	expect.assertions(2);
	expect(() => files.created.times(-1)).toThrow(
		expect.objectContaining({ name: 'InvalidCountError', times: -1 }),
	);
	expect(() => files.created.times({ min: 2, max: 1 })).toThrow(
		expect.objectContaining({ name: 'InvalidCountError', times: { min: 2, max: 1 } }),
	);
});

test('only complete checks can grade a Case', () => {
	expect.assertions(0);
	expectTypeOf<GradeContext['db']>().toEqualTypeOf<ReadonlyMap<string, never>>();
	expectTypeOf(file('a')).not.toExtend<Grader['check']>();
	const parsed = reply.parse(z.string().transform(({ length }) => length));
	expectTypeOf(parsed).not.toExtend<Grader['check']>();
	expectTypeOf(parsed.satisfies()).toExtend<Assertion>();
	expectTypeOf(parsed).toEqualTypeOf<ParsedSelection<number>>();
	expectTypeOf(files.changed).not.toExtend<Assertion>();
	expectTypeOf(HALF).toExtend<Grader['check']>();
	expectTypeOf(threshold(HALF, 0.5)).toExtend<Grader['check']>();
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
	const delayed = assertion({}, async () => await Promise.resolve(unavailable('Pending')));
	const check = or(NO, delayed, NO, UNKNOWN);
	await expect(check.evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Pending\nMissing evidence'),
	);
});

test('async combinators stop only on decisive Evidence', async () => {
	expect.assertions(4);
	const missing = assertion({}, async () => await Promise.resolve(unavailable('Missing')));
	await expect(and(missing, NO, ERROR).evaluate(CONTEXT)).resolves.toMatchObject({
		value: false,
	});
	await expect(or(NO, missing, and(YES, YES), ERROR).evaluate(CONTEXT)).resolves.toStrictEqual(
		pass('Alternative 3 passed.'),
	);
	await expect(and(YES, missing).evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Missing'),
	);
	await expect(or(missing, ERROR).evaluate(CONTEXT)).rejects.toBe(FAILURE);
});

test('nested checks load and bind only the Evidence of the evaluated children', async () => {
	expect.assertions(3);
	const loads: (readonly EvidenceSource[])[] = [];
	let replyText = 'Pending';
	const context = {
		...CONTEXT,
		get trace() {
			return { ...CONTEXT.trace, reply: replyText };
		},
		async load(sources: readonly EvidenceSource[]) {
			await Promise.resolve();
			loads.push(sources);
			replyText = 'Complete';
		},
	};
	const completion = metric({ answer: trace }, inputs => {
		expect(Object.keys(inputs)).toStrictEqual(['answer']);
		return measured(Number(inputs.answer.reply === 'Complete'), 'Complete');
	});
	const rejected = assertion({ mail: database('mail') }, () => fail('Rejected'));
	const check = and(threshold(completion, 1), or(YES, not(rejected)));
	await expect(check.evaluate(context)).resolves.toStrictEqual(pass('All 2 checks passed.'));
	expect(loads).toStrictEqual([[{ kind: 'trace' }]]);
});

test('threshold is inclusive and never resolves a missing measurement', async () => {
	expect.assertions(6);
	await expect(threshold(HALF, 0.5).evaluate(CONTEXT)).resolves.toStrictEqual(
		pass('Measured `0.5`. Required at least `0.5`.'),
	);
	await expect(threshold(HALF, 0.51).evaluate(CONTEXT)).resolves.toStrictEqual(
		fail('Measured `0.5`. Required at least `0.51`.\nHalf'),
	);
	const missing = metric({}, async () => await Promise.resolve(unavailable('Missing')));
	await expect(threshold(missing, 0).evaluate(CONTEXT)).resolves.toStrictEqual(
		unavailable('Missing'),
	);
	expect(() => threshold(HALF, Number.NaN)).toThrow(
		expect.objectContaining({ name: 'InvalidCheckError', field: 'minimum' }),
	);
	expect(() => measured(1.01, 'Too large')).toThrow(
		expect.objectContaining({ name: 'InvalidCheckError', field: 'score' }),
	);
	const negative = metric({}, () => ({ value: -1, rationale: 'Negative' }));
	const invalid = threshold(negative, 0);
	await expect(invalid.evaluate(CONTEXT)).rejects.toMatchObject({
		name: 'InvalidCheckError',
		field: 'metricResult',
	});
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

test('validation and concurrent checks share the typed schema output per Run', async () => {
	expect.assertions(5);
	let parses = 0;
	const size = z.string().transform(({ length }) => ({ size: length }));
	const schema = {
		'~standard': {
			version: 1,
			vendor: 'test',
			async validate(input: unknown) {
				++parses;
				return await size['~standard'].validate(input);
			},
		},
	} as const;
	const parsed = reply.parse(schema);
	const valid = parsed.satisfies();
	const short = parsed.satisfies(value => {
		expectTypeOf(value).toEqualTypeOf<{ size: number }>();
		return value.size < 5;
	});
	const ctx = { ...CONTEXT, trace: { ...CONTEXT.trace, reply: 'abc' } };
	expect(parses).toBe(0);
	await expect(Promise.all([valid.evaluate(ctx), short.evaluate(ctx)])).resolves.toMatchObject([
		{ value: true },
		{ value: true },
	]);
	expect(parses).toBe(1);
	const next = { ...CONTEXT, trace: { ...CONTEXT.trace, reply: 'abcdef' } };
	await expect(short.evaluate(next)).resolves.toMatchObject({ value: false });
	expect(parses).toBe(2);
});

test('a rejected schema fails validation without proving a negative about the output', async () => {
	expect.assertions(4);
	const schema = z
		.string()
		.transform(name => ({ name }))
		.pipe(z.object({ name: z.string().min(1, 'Missing name.') }));
	const parsed = reply.parse(schema);
	const empty = { ...CONTEXT, trace: { ...CONTEXT.trace, reply: '' } };
	const reason = 'The final reply.name: Missing name.';
	await expect(parsed.satisfies().evaluate(empty)).resolves.toStrictEqual(fail(reason));
	await expect(
		not(parsed.satisfies(({ name }) => name === 'draft')).evaluate(empty),
	).resolves.toStrictEqual(unavailable(reason));
	await expect(parsed.satisfies().evaluate(CONTEXT)).resolves.toMatchObject({ value: null });
	await expect(
		file('absent').end.parse(schema).satisfies().evaluate(CONTEXT),
	).resolves.toMatchObject({ value: null });
});

test('a schema can return `undefined` as a successful output', async () => {
	expect.assertions(1);
	const parsed = reply.parse(z.string().transform(text => text.at(0)));
	const ctx = { ...CONTEXT, trace: { ...CONTEXT.trace, reply: '' } };
	await expect(
		parsed.satisfies(value => typeof value === 'undefined').evaluate(ctx),
	).resolves.toMatchObject({ value: true });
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

test('transformed Workspace checks share text within a Run and preserve invalid text', async () => {
	expect.assertions(5);
	using fs = create();
	const root = fs.mount();
	await writeFile(join(root, 'plan.md'), '# **First** step');
	await writeFile(join(root, 'invalid'), Buffer.from([255]));
	const ctx = { ...CONTEXT, workspace: workspaceOf(await WorkspacePlan.read(root)) };
	let reads = 0;
	const { end } = file('plan.md');
	const text = end.transform(extract);
	await expect(
		and(text.exists, end.equals('# **First** step')).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	expect(reads).toBe(0);
	await expect(
		and(text.equals('First step'), end.transform(extract).contains('First')).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	await expect(
		not(file('invalid').end.transform(extract).equals('')).evaluate(ctx),
	).resolves.toMatchObject({ value: null });
	function extract(source: string) {
		++reads;
		return textContent(source);
	}
	expect(reads).toBe(1);
});

test('workspace views respect exact names, file types, and containment', async () => {
	expect.assertions(12);

	using fs = create();
	const volume = fs.mount();
	const root = join(volume, 'workspace');
	await mkdir(root);
	await writeFile(join(root, 'Case'), '[a.*]\r\nB');
	await writeFile(join(root, 'invalid'), Buffer.from([255]));
	await writeFile(join(root, 'binary'), Buffer.from([0]));
	await writeFile(join(volume, 'outside'), 'secret');
	await symlink(volume, join(root, 'link'), 'junction');
	const ctx = { ...CONTEXT, workspace: workspaceOf(await WorkspacePlan.read(root)) };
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
		expect(() => file(path)).toThrow(
			expect.objectContaining({ name: 'InvalidWorkspacePathError', path }),
		);
	}
});

test('sequential checks on a parsed selection share one Workspace read', async () => {
	expect.assertions(2);
	const readText = vi.fn<Workspace['end']['readText']>().mockResolvedValue('42');
	const end = { exists: vi.fn<Workspace['end']['exists']>(), readText };
	const ctx = { ...CONTEXT, workspace: { ...CONTEXT.workspace, end } };
	const count = file('count.txt').end.parse(z.coerce.number());
	const check = and(
		count.satisfies(),
		count.satisfies(n => n === 42),
	);
	await expect(check.evaluate(ctx)).resolves.toMatchObject({ value: true });
	expect(readText).toHaveBeenCalledOnce();
});

test('an I/O error propagates through negation', async () => {
	expect.assertions(1);

	using fs = create();
	const volume = fs.mount();
	const root = join(volume, 'lost');
	const ctx = {
		...CONTEXT,
		workspace: workspaceOf(new WorkspacePlan(new Map([['a', root]]), new Set<string>())),
	};
	const { end } = file('a');
	await expect(not(end.contains('x')).evaluate(ctx)).rejects.toMatchObject({
		code: 'ENOENT',
	});
});

/** The same Workspace at every boundary. */
function workspaceOf(plan: WorkspacePlan) {
	const view = new PlannedView(async () => await Promise.resolve(plan));
	return {
		initial: view,
		start: view,
		end: view,
		root: 'unused',
		changes: [],
	} satisfies Workspace;
}
