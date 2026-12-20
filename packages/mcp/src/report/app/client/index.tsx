import { render } from '@solidjs/web';
import { createEffect, createMemo, createSignal, Match, Switch } from 'solid-js';

import { ReportConnection } from './connection.ts';
import { reduce, WAITING, type AppEvent, type AppState } from './state.ts';
import { SectionReader, Viewer } from './viewer.tsx';

const root = document.querySelector('#report');
if (root === null) throw new Error('Missing report container.');
const connection = new ReportConnection();

// Every host message and user choice goes through one dispatch. Components below only render.
const [state, setState] = createSignal<AppState>(WAITING);
const dispose = render(() => {
	// The host keeps the View state and model context in step with the state.
	createEffect(state, connection.sync);
	const message = createMemo(() => {
		const current = state();
		return typeof current === 'string' && current;
	});
	const reports = createMemo(() => {
		const current = state();
		return typeof current !== 'string' && current;
	});
	return (
		<SectionReader value={connection.readSection}>
			<Switch>
				<Match when={message()}>{text => <main aria-live="polite">{text()}</main>}</Match>
				<Match when={reports()}>
					{current => <Viewer state={current()} dispatch={dispatch} />}
				</Match>
			</Switch>
		</SectionReader>
	);
}, root);

await connection.connect(dispatch, dispose);

function dispatch(event: AppEvent) {
	setState(current => reduce(current, event));
}
