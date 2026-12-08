import { describe, expect, test } from 'vitest';

import { locationsOf, scrubbedCalls } from './index.ts';

const HOME = String.raw`C:\Temp\ascendo-abc\codex\agents\0fb5`;
const STATE = String.raw`C:\Temp\ascendo-abc\codex\agents\+state\0fb5`;
const PROBE = String.raw`${STATE}\plugins\cache\ascendo\probe`;

const locations = locationsOf(
	{ cwd: String.raw`${HOME}\workspace`, home: HOME, state: STATE },
	[{ name: 'probe', root: String.raw`${PROBE}\local` }],
	() => ({}),
);

describe(scrubbedCalls, () => {
	test('scrubs a path that the call escapes itself and keeps a pessimization without a call', () => {
		expect.assertions(1);

		const call = `exec ${JSON.stringify({ cmd: `Get-ChildItem '${PROBE}'` })}`;
		const scrubbed = scrubbedCalls(
			[
				{ plugin: 'probe', reason: 'unexplained', call },
				{ plugin: 'probe', reason: 'opaque' },
			],
			locations,
		);

		const placeholder = String.raw`Get-ChildItem '{{ascendo:state}}\plugins\cache\ascendo\probe'`;
		expect(scrubbed).toStrictEqual([
			{
				plugin: 'probe',
				reason: 'unexplained',
				call: `exec ${JSON.stringify({ cmd: placeholder })}`,
			},
			{ plugin: 'probe', reason: 'opaque' },
		]);
	});
});
