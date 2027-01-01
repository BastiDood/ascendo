import { Pill } from '@ascendo/ui/pill.tsx';

interface ComparisonLabelProps {
	readonly title: string;
	readonly scope: string;
	readonly compact?: boolean;
	readonly compares: string;
}

export function ComparisonLabel({ title, scope, compares, compact = false }: ComparisonLabelProps) {
	return (
		<span class="flex items-center gap-3 *:shrink-0">
			<Pill compact={compact} kind={scope} tone="neutral">
				<span class="font-medium text-foreground">{compares}</span>
			</Pill>
			<span class="text-xs font-semibold text-foreground">{title}</span>
		</span>
	);
}
