import { Page } from '@ascendo/reporter-html/page';
import { ReportMessage } from '@ascendo/ui/report-message.tsx';
import { render } from '@solidjs/web';
import { createMemo, createSignal, Match, Switch } from 'solid-js';

import { ReportConnection } from './connection.ts';
import { LOADING, present, type AppEvent, type AppState } from './state.ts';

const root = document.querySelector('#report');
if (root === null) throw new Error('Missing report container.');
const connection = new ReportConnection();

// Every host message goes through one dispatch. The components below only render.
const [state, setState] = createSignal<AppState>(LOADING);
const dispose = render(() => {
	const message = createMemo(() => {
		const current = state();
		if ('tone' in current) return current;
	});
	const report = createMemo(() => {
		const current = state();
		if ('report' in current) return current.report;
	});
	return (
		<Switch>
			<Match keyed when={message()}>
				{({ tone, text }) => <ReportMessage tone={tone}>{text}</ReportMessage>}
			</Match>
			<Match keyed when={report()}>
				{value => <Page report={value} />}
			</Match>
		</Switch>
	);
}, root);

await connection.connect(dispatch, dispose);

function dispatch(event: AppEvent) {
	setState(present(event));
}
