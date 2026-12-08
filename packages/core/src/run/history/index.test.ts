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

		// The command of the call is a JSON string. It escapes each backslash of the path.
		const call = `exec Get-ChildItem '${PROBE.replaceAll('\\', String.raw`\\`)}'`;
		const scrubbed = scrubbedCalls(
			[
				{ plugin: 'probe', reason: 'unexplained', call },
				{ plugin: 'probe', reason: 'opaque' },
			],
			locations,
		);

		expect(scrubbed).toStrictEqual([
			{
				plugin: 'probe',
				reason: 'unexplained',
				call: String.raw`exec Get-ChildItem '{{ascendo:state}}\\plugins\\cache\\ascendo\\probe'`,
			},
			{ plugin: 'probe', reason: 'opaque' },
		]);
	});
});
