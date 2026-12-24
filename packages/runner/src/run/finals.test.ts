import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import type { WorkspaceChange } from '@ascendo/core';
import { and, file, files as selectedFiles, not } from '@ascendo/core/presets';
import type { JsonObject } from 'type-fest';
import { expect, test } from 'vitest';

import type { Start } from './chain.ts';
import { FinalWorkspaces } from './finals/index.ts';
import type { StoredEntry } from './store.ts';
import { createTrace } from './trace/index.ts';
import { workspaceOf } from './workspace.ts';

test('puts the final workspace together from the start and the changes of each session', async () => {
	expect.assertions(6);

	using fs = create();
	const volume = fs.mount();
	const origin = join(volume, 'start');
	await write(origin, { 'kept.md': 'kept', 'edited.md': 'old', 'gone.md': 'gone' });
	const turn = join(volume, 'turn');
	await write(join(turn, '+workspace'), { 'docs/made.md': 'by the turn' });
	const run = join(volume, 'run');
	await write(join(run, '+workspace'), { 'edited.md': 'new' });

	const world: Start = {
		kind: 'world',
		world: [],
		digest: 'start',
		workspace: { directory: origin, hashes: new Map<string, string>() },
	};
	const finals = new FinalWorkspaces(join(volume, 'finals'));
	const recorded = entry('turn', turn, [{ path: 'docs/made.md', status: 'created' }]);
	await using opened = new AsyncDisposableStack();
	const middle = await finals.open(opened, world, recorded);
	const start = turnStart(recorded, world);
	const changes: WorkspaceChange[] = [
		{ path: 'edited.md', status: 'modified' },
		{ path: 'gone.md', status: 'deleted' },
	];
	const final = await finals.open(opened, start, entry('run', run, changes));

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
	expect(files.sort()).toStrictEqual(['docs', 'docs/made.md', 'edited.md', 'kept.md'].sort());
	await expect(readFile(join(final, 'edited.md'), 'utf8')).resolves.toBe('new');
	await expect(readFile(join(middle, 'edited.md'), 'utf8')).resolves.toBe('old');
});

test('readers of a failed Recording share the failure and leave no partial Workspace', async () => {
	expect.assertions(2);

	using fs = create();
	const volume = fs.mount();
	const root = join(volume, 'finals');
	const finals = new FinalWorkspaces(root);
	await write(join(volume, '+workspace'), { 'present.txt': 'ready' });
	const recorded = entry('turn', volume, [
		{ path: 'present.txt', status: 'created' },
		{ path: 'missing.txt', status: 'created' },
	]);
	const start = turnStart(recorded, { kind: 'world', world: [], digest: 'start' });
	const reads = await Promise.allSettled([finals.startOf(start), finals.startOf(start)]);

	expect(reads).toMatchObject([
		{ status: 'rejected', reason: { code: 'ENOENT' } },
		{ status: 'rejected', reason: { code: 'ENOENT' } },
	]);
	await expect(readdir(root)).resolves.toStrictEqual([]);
});

async function write(directory: string, files: Readonly<Record<string, string>>) {
	await Promise.all(
		Object.entries(files).map(async ([path, text]) => {
			const file = join(directory, path);
			await mkdir(join(file, '..'), { recursive: true });
			await writeFile(file, text);
		}),
	);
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
