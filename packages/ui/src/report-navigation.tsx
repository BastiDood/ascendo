import type { JSX } from '@solidjs/web';
import { For, type Setter } from 'solid-js';

interface NavigationProps {
	readonly reports: readonly { harness: string; base: string }[];
	readonly sections: readonly (readonly [path: string, label: string])[];
	readonly selectHarness: Setter<string>;
	readonly selectSection: Setter<string>;
	readonly children: JSX.Element;
}

const SELECT = 'rounded-md border bg-background px-2 py-1 text-sm text-foreground';

export function ReportNavigation(props: NavigationProps) {
	return (
		<>
			<nav class="flex flex-wrap items-center gap-2 border-b px-3 py-2">
				<select
					aria-label="Harness"
					class={SELECT}
					onChange={({ currentTarget }) => {
						props.selectHarness(currentTarget.value);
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
						props.selectSection(currentTarget.value);
					}}
				>
					<For each={props.sections}>
						{([path, label]) => <option value={path}>{label}</option>}
					</For>
				</select>
			</nav>
			<main aria-live="polite" class="space-y-2 px-3 py-2 text-sm">
				{props.children}
			</main>
		</>
	);
}
