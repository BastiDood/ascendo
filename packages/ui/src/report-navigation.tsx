import type { JSX } from '@solidjs/web';
import { For, type Setter } from 'solid-js';

interface NavigationProps<Section extends string> {
	readonly reports: readonly { harness: string; base: string }[];
	readonly sections: readonly Section[];
	readonly sectionLabel: (section: Section) => string;
	readonly selectHarness: Setter<string>;
	readonly selectSection: (section: Section) => void;
	readonly children: JSX.Element;
}

const SELECT = 'rounded-md border bg-background px-2 py-1 text-sm text-foreground';

export function ReportNavigation<Section extends string>(props: NavigationProps<Section>) {
	return (
		<>
			<nav class="flex flex-wrap items-center gap-2 border-b px-3 py-2">
				<select
					aria-label="Harness"
					class={SELECT}
					onChange={({ currentTarget }) => {
						const report = props.reports[currentTarget.selectedIndex];
						if (typeof report !== 'undefined') props.selectHarness(report.base);
					}}
				>
					<For each={props.reports}>
						{({ harness, base }) => <option value={base}>{harness}</option>}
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
						{path => <option value={path}>{props.sectionLabel(path)}</option>}
					</For>
				</select>
			</nav>
			<main aria-live="polite" class="space-y-2 px-3 py-2 text-sm">
				{props.children}
			</main>
		</>
	);
}
