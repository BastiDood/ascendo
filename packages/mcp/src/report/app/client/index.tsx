import { render } from '@solidjs/web';
import { createSignal, Show } from 'solid-js';

import { ReportConnection, WAITING, type ToolResult } from './connection.ts';
import { SectionReader, Viewer } from './viewer.tsx';

const root = document.querySelector('#report');
if (root === null) throw new Error('Missing report container.');
const connection = new ReportConnection();
const [result, setResult] = createSignal<ToolResult>(WAITING);
const dispose = render(
	() => (
		<SectionReader value={connection.readSection}>
			<Show keyed when={result()}>
				{value =>
					typeof value === 'string' ? (
						<main aria-live="polite">{value}</main>
					) : (
						<Viewer reports={value} />
					)
				}
			</Show>
		</SectionReader>
	),
	root,
);

await connection.connect(value => {
	setResult(value);
}, dispose);
