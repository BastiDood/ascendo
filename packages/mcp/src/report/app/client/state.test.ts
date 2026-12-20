import { expect, test } from 'vitest';

import { PAGE_META } from '#report/page.ts';

import { present, type AppEvent } from './state.ts';

test('shows the page of the report in the Tool result', () => {
	expect.assertions(1);
	expect(present(result({ _meta: { [PAGE_META]: '<main />' } }))).toStrictEqual({
		page: '<main />',
	});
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

test('explains a result without the page', () => {
	expect.assertions(2);
	expect(present(result({}))).toMatchObject({ tone: 'error' });
	expect(present(result({ _meta: { [PAGE_META]: 42 } }))).toMatchObject({ tone: 'error' });
});

function result(fields: Partial<Extract<AppEvent, { type: 'result' }>['result']>) {
	return { type: 'result', result: { content: [], ...fields } } satisfies AppEvent;
}
