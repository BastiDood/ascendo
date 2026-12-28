import { locationsOf, HiddenLocations } from '@ascendo/adapter/locations';
import { describe, expect, test } from 'vitest';

import { scrubbedCauses } from './causes.ts';

const INVOCATION = String.raw`C:\Temp\ascendo-abc`;
const HOME = String.raw`${INVOCATION}\codex\agents\0fb5`;
const STATE = String.raw`${INVOCATION}\codex\agents\+state\0fb5`;
const PROBE = String.raw`${STATE}\plugins\cache\ascendo\probe`;

const locations = locationsOf(
	{ invocation: INVOCATION, cwd: String.raw`${HOME}\workspace`, home: HOME, state: STATE },
	() => ({}),
	[
		{ name: 'probe', root: String.raw`${PROBE}\local` },
		{ name: 'oncall', root: String.raw`${INVOCATION}\+plugins\plugins\oncall` },
	],
);

describe(scrubbedCauses, () => {
	test('scrubs a path that the call escapes itself and keeps a pessimization without a cause', () => {
		expect.assertions(1);

		// The command of the call is a JSON string. It escapes each backslash of the path.
		const call = `exec Get-ChildItem '${PROBE.replaceAll('\\', String.raw`\\`)}'`;
		const { pessimized } = scrubbedCauses(
			{
				pessimized: [
					{ plugin: 'probe', reason: 'unexplained', cause: { kind: 'call', text: call } },
					{ plugin: 'probe', reason: 'opaque' },
				],
				disclosed: [],
			},
			scrub,
		);

		expect(pessimized).toStrictEqual([
			{
				plugin: 'probe',
				reason: 'unexplained',
				cause: {
					kind: 'call',
					text: String.raw`exec Get-ChildItem '{{ascendo:state}}\\plugins\\cache\\ascendo\\probe'`,
				},
			},
			{ plugin: 'probe', reason: 'opaque' },
		]);
	});

	test('scrubs a directory below the invocation that holds the plugin roots', () => {
		expect.assertions(1);

		const call = String.raw`Glob {"path":"C:\\Temp\\ascendo-abc\\+plugins\\plugins"}`;
		const {
			pessimized: [scrubbed],
		} = scrubbedCauses(
			{
				pessimized: [
					{
						plugin: 'oncall',
						reason: 'unexplained',
						cause: { kind: 'call', text: call },
					},
				],
				disclosed: [],
			},
			scrub,
		);

		expect(scrubbed).toStrictEqual({
			plugin: 'oncall',
			reason: 'unexplained',
			cause: {
				kind: 'call',
				text: String.raw`Glob {"path":"{{ascendo:invocation}}\\+plugins\\plugins"}`,
			},
		});
	});

	test('scrubs the cause of a disclosure', () => {
		expect.assertions(1);

		const call = String.raw`Bash {"command":"uv run C:\\Temp\\ascendo-abc\\+plugins\\plugins\\oncall\\scripts\\page.py"}`;
		const { disclosed } = scrubbedCauses(
			{
				pessimized: [],
				disclosed: [
					{
						plugin: 'oncall',
						reason: 'script',
						files: ['scripts/page.py'],
						cause: { kind: 'call', text: call },
					},
				],
			},
			scrub,
		);

		expect(disclosed).toStrictEqual([
			{
				plugin: 'oncall',
				reason: 'script',
				files: ['scripts/page.py'],
				cause: {
					kind: 'call',
					text: String.raw`Bash {"command":"uv run {{ascendo:plugin:oncall}}\\scripts\\page.py"}`,
				},
			},
		]);
	});
});

function scrub(text: string) {
	const machine = { host: '/home/ana', project: '/home/ana/app', spell: () => ({}) };
	return new HiddenLocations(locations, machine).replace(text);
}
