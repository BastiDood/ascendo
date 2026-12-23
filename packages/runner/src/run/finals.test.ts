import { mkdir, mkdtempDisposable, readdir, readFile, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

import type { WorkspaceChange } from '@ascendo/core';
import { and, file, files as selectedFiles, not } from '@ascendo/core/presets';
import type { JsonObject } from 'type-fest';
import { expect, test } from 'vitest';

import type { Start } from './chain.ts';
import { FinalWorkspaces } from './finals.ts';
import type { StoredEntry } from './store.ts';
import { createTrace } from './trace/index.ts';
import { workspaceOf } from './workspace.ts';

test('puts the final workspace together from the start and the changes of each session', async () => {
	expect.assertions(6);

	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const origin = join(temp.path, 'start');
	await write(origin, { 'kept.md': 'kept', 'edited.md': 'old', 'gone.md': 'gone' });
	const turn = join(temp.path, 'turn');
	await write(join(turn, '+workspace'), { 'docs/made.md': 'by the turn' });
	const run = join(temp.path, 'run');
	await write(join(run, '+workspace'), { 'edited.md': 'new' });

	const world: Start = {
		kind: 'world',
		world: [],
		digest: 'start',
		workspace: { directory: origin, hashes: new Map<string, string>() },
	};
	const finals = new FinalWorkspaces(join(temp.path, 'finals'));
	const recorded = entry('turn', turn, [{ path: 'docs/made.md', status: 'created' }]);
	await using opened = new AsyncDisposableStack();
	const middle = await finals.open(recorded, world, opened);
	const start = turnStart(recorded, world);
	const changes: WorkspaceChange[] = [
		{ path: 'edited.md', status: 'modified' },
		{ path: 'gone.md', status: 'deleted' },
	];
	const final = await finals.open(entry('run', run, changes), start, opened);

	const ctx = {
		runtime: 'claude',
		trace: createTrace({ session: { errors: [] }, transcript: [], agents: [], gaps: [] }),
		workspace: workspaceOf(start, final, changes, await finals.startOf(start)),
		db: {},
	} as const;
	const { initial, start: resumed, preserved, end, created } = file('docs/made.md');
	const { initial: before, modified, end: after } = file('edited.md');
	const { deleted } = file('gone.md');
	const { preserved: absent } = file('absent');
	await expect(
		and(
			not(initial.exists),
			resumed.contains('by the turn'),
			preserved,
			end.exists,
			not(created),
		).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	await expect(
		and(before.equals('old'), modified, after.equals('new'), deleted, not(absent)).evaluate(
			ctx,
		),
	).resolves.toMatchObject({ value: true });
	await expect(
		and(
			selectedFiles.deleted.times(1),
			selectedFiles.modified.where(path => path.endsWith('.md')).times(1),
			selectedFiles.changed.satisfies(paths => paths.length === 2),
		).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	const files = await readdir(final, { recursive: true });
	expect(files.sort()).toStrictEqual(
		['docs', join('docs', 'made.md'), 'edited.md', 'kept.md'].sort(),
	);
	await expect(readFile(join(final, 'edited.md'), 'utf8')).resolves.toBe('new');
	await expect(readFile(join(middle, 'edited.md'), 'utf8')).resolves.toBe('old');
});

test('a file and a directory can trade places', async () => {
	expect.assertions(1);

	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const origin = join(temp.path, 'start');
	await write(origin, { 'a/old.md': 'old', b: 'old' });
	const run = join(temp.path, 'run');
	await write(join(run, '+workspace'), { a: 'new', 'b/new.md': 'new' });
	const world: Start = {
		kind: 'world',
		world: [],
		digest: 'start',
		workspace: { directory: origin, hashes: new Map<string, string>() },
	};
	const swapped = entry('run', run, [
		{ path: 'a', status: 'created' },
		{ path: 'a/old.md', status: 'deleted' },
		{ path: 'b', status: 'deleted' },
		{ path: 'b/new.md', status: 'created' },
	]);

	await using opened = new AsyncDisposableStack();
	const final = await new FinalWorkspaces(join(temp.path, 'finals')).open(swapped, world, opened);
	const files = await readdir(final, { recursive: true });
	expect(files.sort()).toStrictEqual(['a', 'b', join('b', 'new.md')]);
});

test('refuses a stored change outside the workspace', async () => {
	expect.assertions(1);

	await using temp = await mkdtempDisposable(join(tmpdir(), 'ascendo-'));
	const finals = new FinalWorkspaces(join(temp.path, 'finals'));
	const escaping = entry('run', temp.path, [{ path: '../../outside.md', status: 'deleted' }]);

	await using opened = new AsyncDisposableStack();
	await expect(
		finals.open(escaping, { kind: 'world', world: [], digest: 'start' }, opened),
	).rejects.toThrow('outside the workspace');
});

async function write(directory: string, files: Readonly<Record<string, string>>) {
	for (const [path, text] of Object.entries(files)) {
		const file = join(directory, path);
		// oxlint-disable-next-line no-await-in-loop -- a few fixture files
		await mkdir(join(file, '..'), { recursive: true });
		// oxlint-disable-next-line no-await-in-loop -- a few fixture files
		await writeFile(file, text);
	}
}

function turnStart(recorded: StoredEntry, origin: Start) {
	const conversation = { id: 'setup', directory: 'setup' };
	return {
		kind: 'turn',
		job: {
			turn: {
				id: 'ask',
				conversation,
				prompt: '',
				overrides: new Map<string, JsonObject>(),
				plugins: [],
				world: [],
				directory: 'setup/ask',
				graders: [],
				judges: [],
			},
			condition: 'plugin',
			before: null,
			judgeSteps: 0,
			downstream: 0,
			priority: 0,
		},
		origin,
		entry: recorded,
		world: [],
		digest: recorded.id,
	} satisfies Start;
}

function entry(id: string, evidence: string, changes: WorkspaceChange[]) {
	const observed = { whole: [], excerpts: {} };
	return {
		id,
		chain: 'chain',
		startedAt: id,
		completed: true,
		state: {},
		observed,
		directory: id,
		evidence: { directory: evidence, ddl: {}, changes },
		scores: new Set<string>(),
		session: {
			startedAt: id,
			versions: ['1.0.0'],
			session: { errors: [] },
			triggers: [],
			state: {},
			observed,
			pessimized: [],
			disclosed: [],
		},
	} satisfies StoredEntry;
}
