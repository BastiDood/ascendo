import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import type { AdapterSettings, WorkspaceChange } from '@ascendo/core';
import {
	and,
	assertion,
	file,
	files as selectedFiles,
	not,
	pass,
	workspace,
} from '@ascendo/core/presets';
import { expect, test } from 'vitest';

import type { Start } from './chain.ts';
import { discoveredCheck } from './discover/check.fixture.ts';
import { FinalWorkspaces } from './finals/index.ts';
import { CheckEvidence, SessionEvidence } from './grade/index.ts';
import type { DigestedServer } from './invocation.ts';
import type { StoredEntry } from './store.ts';

test('puts the final workspace together from the start and the changes of each session', async () => {
	expect.assertions(7);

	using fs = create();
	const volume = fs.mount();
	const origin = join(volume, 'start');
	await write(origin, { 'kept.md': 'kept', 'edited.md': 'old', 'gone.md': 'gone' });
	const earlier = join(volume, 'earlier');
	await write(join(earlier, '+workspace'), { 'docs/made.md': 'by the earlier message' });
	const run = join(volume, 'run');
	await write(join(run, '+workspace'), { 'edited.md': 'new' });

	const world: Start = {
		kind: 'world',
		world: [],
		digest: 'start',
		workspace: { directory: origin, hashes: new Map<string, string>() },
	};
	const finals = new FinalWorkspaces(join(volume, 'finals'));
	const answered = entry('earlier', earlier, [{ path: 'docs/made.md', status: 'created' }]);
	await using opened = new AsyncDisposableStack();
	const start = turnStart(answered, world);
	const middle = await finals.open(opened, await finals.before(start));
	const changes: WorkspaceChange[] = [
		{ path: 'edited.md', status: 'modified' },
		{ path: 'gone.md', status: 'deleted' },
	];
	await using session = new SessionEvidence(
		{
			invocation: {
				runtime: 'claude',
				restore: text => text,
				finals,
				servers: new Map<string, DigestedServer>(),
			},
			entry: entry('run', run, changes),
			start,
		},
		false,
	);

	using ctx = new CheckEvidence(session);
	const { initial, start: resumed, preserved, end, created } = file('docs/made.md');
	const { initial: before, modified, end: after } = file('edited.md');
	const { deleted } = file('gone.md');
	const { preserved: absent } = file('absent');
	await expect(
		discoveredCheck(
			and(
				not(initial.exists),
				resumed.contains('by the earlier message'),
				preserved,
				end.exists,
				not(created),
			),
		).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	await expect(
		discoveredCheck(
			and(before.equals('old'), modified, after.equals('new'), deleted, not(absent)),
		).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	await expect(
		discoveredCheck(
			and(
				selectedFiles.deleted.times(1),
				selectedFiles.modified.where(path => path.endsWith('.md')).times(1),
				selectedFiles.changed.satisfies(paths => paths.length === 2),
			),
		).evaluate(ctx),
	).resolves.toMatchObject({ value: true });
	const everything = assertion({ workspace }, async ({ workspace: { initial, start, end } }) => {
		const seen = await Promise.all([
			initial.readText('edited.md'),
			start.readText('docs/made.md'),
			end.readText('edited.md'),
		]);
		return pass(seen.join('|'));
	});
	await expect(discoveredCheck(everything).evaluate(ctx)).resolves.toMatchObject({
		rationale: 'old|by the earlier message|new',
	});
	const { root: final } = ctx.workspace;
	const files = await readdir(final, { recursive: true });
	expect(files.sort()).toStrictEqual(['docs', 'docs/made.md', 'edited.md', 'kept.md'].sort());
	await expect(readFile(join(final, 'edited.md'), 'utf8')).resolves.toBe('new');
	await expect(readFile(join(middle, 'edited.md'), 'utf8')).resolves.toBe('old');
});

test('a failed copy leaves no partial Workspace', async () => {
	expect.assertions(2);

	using fs = create();
	const volume = fs.mount();
	const root = join(volume, 'finals');
	const finals = new FinalWorkspaces(root);
	await write(join(volume, '+workspace'), { 'present.txt': 'ready' });
	const answered = entry('earlier', volume, [
		{ path: 'present.txt', status: 'created' },
		{ path: 'missing.txt', status: 'created' },
	]);
	const start = turnStart(answered, { kind: 'world', world: [], digest: 'start' });
	const plan = await finals.before(start);
	{
		await using opened = new AsyncDisposableStack();
		await expect(finals.open(opened, plan)).rejects.toMatchObject({ code: 'ENOENT' });
	}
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
				triggers: { checked: [], expected: [] },
				overrides: new Map<string, AdapterSettings>(),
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
