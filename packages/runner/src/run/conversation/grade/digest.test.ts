import { mkdir, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { create } from 'node:vfs';

import { expect, test } from 'vitest';

import { codeDigests, graderSources } from '#grading/digest.ts';
import { ModuleGraph } from '#sources/modules.ts';
import { caseOf, checkOf, judgeOf } from '#suite/discover/cases/case.fixture.ts';

const CACHED = checkOf('cached.ts');
const UNCACHED = checkOf('uncached.ts', { cache: false });

test.for([
	{ file: 'cached.ts', changes: ['cached.ts', 'uncached.ts'] },
	{ file: 'uncached.ts', changes: ['uncached.ts'] },
	{ file: 'tone.md', changes: ['uncached.ts'] },
	{ file: 'fixtures/order.json', changes: ['cached.ts', 'uncached.ts'] },
])('an edit of `$file` changes the digest of $changes', async ({ file, changes }) => {
	expect.assertions(1);

	using fs = create();
	const suite = fs.mount();
	const evalCase = caseOf({
		directory: join(suite, 'refund'),
		graders: [CACHED, UNCACHED],
		judges: [judgeOf('tone.md')],
	});
	const root = join(evalCase.directory, '+graders');
	await mkdir(join(root, 'fixtures'), { recursive: true });
	await Promise.all(
		['cached.ts', 'uncached.ts', 'tone.md', 'fixtures/order.json'].map(
			async name => await writeFile(join(root, name), name),
		),
	);

	const before = await digests();
	await writeFile(join(root, file), 'edited');
	const after = await digests();
	expect(after.filter(({ digest }, index) => digest !== before[index]?.digest)).toMatchObject(
		changes.map(id => ({ id })),
	);

	async function digests() {
		const own = codeDigests(graderSources(new ModuleGraph(suite))).get(evalCase);
		return await Promise.all(
			[CACHED, UNCACHED].map(async grader => {
				const { digest } = await own.get(grader);
				return { id: grader.id, digest };
			}),
		);
	}
});
