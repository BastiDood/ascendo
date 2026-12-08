import { describe, expect, test } from 'vitest';

import { scrub, scrubbedCalls, sessionLocations } from './index.ts';

const HOME = String.raw`C:\Temp\ascendo-abc\codex\agents\0fb5`;
const STATE = String.raw`C:\Temp\ascendo-abc\codex\state\0fb5\.codex`;
const PROBE = `${STATE}\\plugins\\cache\\ascendo\\probe`;

const paths = { cwd: `${HOME}\\workspace`, home: HOME };
const plugins = [{ name: 'probe', root: `${PROBE}\\local` }];
const spelling = {
	spell: () => ({}),
	stateDirectory: (home: string) => `${home.replace('agents', 'state')}\\.codex`,
};

describe(sessionLocations, () => {
	test('scrubs a path below the state directory that the harness gives for the home', () => {
		expect.assertions(1);

		const locations = sessionLocations(paths, plugins, spelling);

		expect(scrub(`Get-ChildItem '${PROBE}' -Recurse`, locations)).toBe(
			String.raw`Get-ChildItem '{{ascendo:state}}\plugins\cache\ascendo\probe' -Recurse`,
		);
	});
});

describe(scrubbedCalls, () => {
	test('scrubs a path that the call escapes itself and keeps a pessimization without a call', () => {
		expect.assertions(1);

		const call = `exec ${JSON.stringify({ cmd: `Get-ChildItem '${PROBE}'` })}`;
		const scrubbed = scrubbedCalls(
			[
				{ plugin: 'probe', reason: 'unexplained', call },
				{ plugin: 'probe', reason: 'opaque' },
			],
			sessionLocations(paths, plugins, spelling),
		);

		expect(scrubbed).toStrictEqual([
			{
				plugin: 'probe',
				reason: 'unexplained',
				call: `exec ${JSON.stringify({ cmd: String.raw`Get-ChildItem '{{ascendo:state}}\plugins\cache\ascendo\probe'` })}`,
			},
			{ plugin: 'probe', reason: 'opaque' },
		]);
	});
});
