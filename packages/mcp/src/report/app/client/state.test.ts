import { REPORT_VERSION, type Report } from '@ascendo/reporter';
import { expect, test } from 'vitest';

import { REPORT_META } from '#report/page.ts';

import { present, type AppEvent } from './state.ts';

test('shows the report from Tool result metadata', () => {
	expect.assertions(1);
	const run = { harness: 'test', runtime: 'test', settings: {} };
	const usage = {
		inputTokens: 0,
		outputTokens: 0,
		cacheReadInputTokens: 0,
		cacheCreationInputTokens: 0,
	};
	const versions = { run: [], judge: [] };
	const report = {
		version: REPORT_VERSION,
		mode: 'lite',
		id: 'test',
		suite: 'example',
		globs: [],
		startedAt: '2026-01-01T00:00:00Z',
		settings: { concurrency: 1, votes: 1, maxRuns: 3, run, judge: run },
		versions: { run: '1', judge: '1' },
		stale: [],
		confidence: 0.95,
		runs: [],
		cost: { agent: usage, judge: usage },
		cases: [],
		roles: [],
		verdicts: [],
		attemptLimit: 1,
		inputs: {
			plugins: {},
			run,
			definitions: {},
			versions: { baseline: versions, plugin: versions },
			observed: {},
		},
	} satisfies Report;
	expect(present(result({ _meta: { [REPORT_META]: report } }))).toStrictEqual({ report });
});

test('shows the text of a failed Tool call as an error', () => {
	expect.assertions(2);
	const content = [
		{ type: 'text' as const, text: 'No local reports for claude.' },
		{ type: 'text' as const, text: 'Run an evaluation first.' },
	];
	expect(present(result({ content, isError: true }))).toStrictEqual({
		tone: 'error',
		text: 'No local reports for claude.\nRun an evaluation first.',
	});
	expect(present(result({ isError: true }))).toMatchObject({ tone: 'error' });
});

test('explains a missing or invalid report', () => {
	expect.assertions(2);
	expect(present(result({}))).toMatchObject({ tone: 'error' });
	expect(present(result({ _meta: { [REPORT_META]: '<main />' } }))).toMatchObject({
		tone: 'error',
	});
});

function result(fields: Partial<Extract<AppEvent, { type: 'result' }>['result']>) {
	return { type: 'result', result: { content: [], ...fields } } satisfies AppEvent;
}
