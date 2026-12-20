import { localizeTimestamps } from '@ascendo/reporter-html/browser';
import { REPORT_SECTIONS, sectionLabel } from '@ascendo/reporter/sections';
import { ReportNavigation } from '@ascendo/ui/report-navigation.tsx';
import {
	createContext,
	createMemo,
	Loading,
	onCleanup,
	onSettled,
	Show,
	useContext,
} from 'solid-js';

import type { SectionResult } from './connection.ts';
import type { AppEvent, ReportState } from './state.ts';

export const SectionReader =
	createContext<(uri: string, signal: AbortSignal) => Promise<SectionResult>>();

/** Render the reports of the state. Each user choice goes to `dispatch`. */
export function Viewer(props: {
	readonly state: ReportState;
	readonly dispatch: (event: AppEvent) => void;
}) {
	const uri = createMemo(() => {
		const { report, section } = props.state.view;
		return `${report.base}/${section}`;
	});
	return (
		<ReportNavigation
			reports={props.state.reports}
			sections={REPORT_SECTIONS}
			sectionLabel={sectionLabel}
			selected={props.state.view}
			selectReport={report => {
				props.dispatch({ type: 'report', report });
			}}
			selectSection={section => {
				props.dispatch({ type: 'section', section });
			}}
		>
			<Loading on={uri()} fallback="Loading report...">
				<Section uri={uri()} />
			</Loading>
		</ReportNavigation>
	);
}

function Section(props: { readonly uri: string }) {
	const readSection = useContext(SectionReader);
	const fragment = createMemo(async () => {
		const controller = new AbortController();
		onCleanup(() => controller.abort());
		return await readSection(props.uri, controller.signal);
	});
	return (
		<Show keyed when={fragment()}>
			{value =>
				typeof value === 'string' ? value : <div ref={localize} innerHTML={value.text} />
			}
		</Show>
	);
}

function localize(element: HTMLElement) {
	onSettled(() => {
		localizeTimestamps(element.querySelectorAll('time'));
	});
}
