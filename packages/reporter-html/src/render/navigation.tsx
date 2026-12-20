import type { SectionChoices } from '#render/contract.ts';

interface NavigationProps {
	readonly sections: SectionChoices;
}

const SELECT = 'rounded-md border bg-background px-2 py-1 text-sm text-foreground';

export function Navigation({ sections }: NavigationProps) {
	return (
		<div class="bg-background text-foreground tabular-nums">
			<nav hidden class="flex flex-wrap items-center gap-2 border-b px-3 py-2">
				<select aria-label="Harness" class={SELECT} />
				<select aria-label="Report section" class={SELECT}>
					{sections.map(([path, label]) => (
						<option value={path}>{label}</option>
					))}
				</select>
			</nav>
			<main aria-live="polite" class="space-y-2 px-3 py-2 text-sm">
				Waiting for evaluation results...
			</main>
		</div>
	);
}
