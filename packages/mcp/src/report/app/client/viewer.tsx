import { localizeTimestamps } from '@ascendo/reporter-html/browser';
import { REPORT_SECTIONS, sectionLabel, type ReportSection } from '@ascendo/reporter/sections';
import { ReportNavigation } from '@ascendo/ui/report-navigation.tsx';
import {
	createContext,
	createMemo,
	createSignal,
	Loading,
	onCleanup,
	onSettled,
	Show,
	useContext,
} from 'solid-js';

import type { SectionResult } from './connection.ts';
import type { ReportReference } from './references.ts';

export const SectionReader =
	createContext<(uri: string, signal: AbortSignal) => Promise<SectionResult>>();

export function Viewer({ reports }: { readonly reports: readonly ReportReference[] }) {
	const [first] = reports;
	if (typeof first === 'undefined') {
		return <main aria-live="polite">No reports were produced.</main>;
	}

	const [base, setBase] = createSignal(first.base);
	const [section, setSection] = createSignal<ReportSection>(REPORT_SECTIONS[0]);
	const uri = createMemo(() => `${base()}/${section()}`);
	return (
		<ReportNavigation
			reports={reports}
			sections={REPORT_SECTIONS}
			sectionLabel={sectionLabel}
			selectHarness={setBase}
			selectSection={value => {
				setSection(value);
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
