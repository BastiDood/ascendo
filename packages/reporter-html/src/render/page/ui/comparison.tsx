import { Pill } from '@ascendo/ui/pill.tsx';

interface ComparisonLabelProps {
	readonly title: string;
	readonly scope: string;
	readonly compares: string;
}

export function ComparisonLabel({ title, scope, compares }: ComparisonLabelProps) {
	return (
		<span class="flex shrink-0 items-center gap-3">
			<span class="text-xs font-semibold text-foreground">{title}</span>
			<Pill compact kind={scope} tone="neutral">
				<span class="font-medium text-foreground">{compares}</span>
			</Pill>
		</span>
	);
}
