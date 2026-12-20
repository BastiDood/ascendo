import type { JSX } from '@solidjs/web';
import { For } from 'solid-js';

interface NavigationReport {
	readonly harness: string;
	readonly base: string;
}

interface NavigationProps<Report extends NavigationReport, Section extends string> {
	readonly reports: readonly Report[];
	readonly sections: readonly Section[];
	readonly sectionLabel: (section: Section) => string;
	/** The report and section that the controls show. */
	readonly selected: { readonly report: Report; readonly section: Section };
	readonly selectReport: (report: Report) => void;
	readonly selectSection: (section: Section) => void;
	readonly children: JSX.Element;
}

const SELECT = 'rounded-md border bg-background px-2 py-1 text-sm text-foreground';

export function ReportNavigation<Report extends NavigationReport, Section extends string>(
	props: NavigationProps<Report, Section>,
) {
	return (
		<>
			<nav class="flex flex-wrap items-center gap-2 border-b px-3 py-2">
				<select
					aria-label="Harness"
					class={SELECT}
					onChange={({ currentTarget }) => {
						const report = props.reports[currentTarget.selectedIndex];
						if (typeof report !== 'undefined') props.selectReport(report);
					}}
				>
					<For each={props.reports}>
						{report => (
							<option value={report.base} selected={report === props.selected.report}>
								{report.harness}
							</option>
						)}
					</For>
				</select>
				<select
					aria-label="Report section"
					class={SELECT}
					onChange={({ currentTarget }) => {
						const section = props.sections[currentTarget.selectedIndex];
						if (typeof section !== 'undefined') props.selectSection(section);
					}}
				>
					<For each={props.sections}>
						{path => (
							<option value={path} selected={path === props.selected.section}>
								{props.sectionLabel(path)}
							</option>
						)}
					</For>
				</select>
			</nav>
			<main aria-live="polite" class="space-y-2 px-3 py-2 text-sm">
				{props.children}
			</main>
		</>
	);
}
