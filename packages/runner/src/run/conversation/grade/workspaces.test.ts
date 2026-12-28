import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import type { WorkspaceChange } from '@ascendo/core';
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

import type { StoredEvidence } from '#store/index.ts';
import { caseOf } from '#suite/discover/cases/case.fixture.ts';
import { discoveredCheck } from '#suite/discover/cases/check.fixture.ts';

import { CheckEvidence } from './checks/index.ts';
import { FinalWorkspaces } from './workspaces/index.ts';

const START = { id: 'refund', digest: 'start', external: [] };
const MESSAGE = {
	case: caseOf(),
	key: 'chain',
	settings: {},
	path: [0] as const,
	isSelected: true,
	isFollowed: false,
	declared: { dependencies: new Set<string>(), files: [] },
};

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

	const copy = { directory: origin, hashes: new Map<string, string>() };
	const workspaces = new FinalWorkspaces(join(volume, 'finals'), {
		workspace: async () => await Promise.resolve(copy),
	});
	const answered = [evidenceIn(earlier, [{ path: 'docs/made.md', status: 'created' }])];
	await using opened = new AsyncDisposableStack();
	const middle = await workspaces.open(
		opened,
		await workspaces.before({ start: START, earlier: answered }),
	);
	const changes: WorkspaceChange[] = [
		{ path: 'edited.md', status: 'modified' },
		{ path: 'gone.md', status: 'deleted' },
	];
	await using ctx = new CheckEvidence({
		runtime: 'claude',
		restore: text => text,
		workspaces,
		conversation: { start: START, messages: [MESSAGE] },
		earlier: answered,
		evidence: evidenceIn(run, changes),
	});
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
	const workspaces = new FinalWorkspaces(root, {
		async workspace() {
			await Promise.resolve();
		},
	});
	await write(join(volume, '+workspace'), { 'present.txt': 'ready' });
	const answered = evidenceIn(volume, [
		{ path: 'present.txt', status: 'created' },
		{ path: 'missing.txt', status: 'created' },
	]);
	const plan = await workspaces.before({ start: START, earlier: [answered] });
	{
		await using opened = new AsyncDisposableStack();
		await expect(workspaces.open(opened, plan)).rejects.toMatchObject({ code: 'ENOENT' });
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

function evidenceIn(directory: string, changes: WorkspaceChange[]) {
	return { directory, ddl: {}, changes } satisfies StoredEvidence;
}
