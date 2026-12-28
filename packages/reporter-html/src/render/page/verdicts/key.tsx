import { formatRate } from '@ascendo/format';
import { DOT_REFERENCE, DOT_SUBJECT } from '@ascendo/ui/charts.tsx';
import { IntervalBar } from '@ascendo/ui/interval.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';

/** What each mark of the interval plots means. It sits under their table. */
export function IntervalKey({ confidence }: { confidence: number }) {
	return (
		<span class="flex items-center gap-4 text-xs text-muted-foreground">
			<span class="flex items-center gap-1.5">
				<span class={DOT_REFERENCE} />
				From
			</span>
			<span class="flex items-center gap-1.5">
				<span class={DOT_SUBJECT} />
				To
			</span>
			<span class="flex items-center gap-1.5">
				<span class="size-2.5 rounded-full bg-muted-foreground" />
				Estimate
			</span>
			<Popover
				id="interval-method"
				label={`Explain how the report builds the ${formatRate(confidence)} confidence interval.`}
				class="flex items-center gap-1.5 underline decoration-muted-foreground decoration-dotted underline-offset-4 hover:text-foreground"
				trigger={
					<>
						<svg aria-hidden="true" class="h-3 w-6 overflow-visible">
							<IntervalBar fill="text-muted-foreground" />
						</svg>
						{formatRate(confidence)} Confidence Interval
					</>
				}
			>
				<IntervalMethod confidence={confidence} />
			</Popover>
			<span class="flex items-center gap-1.5">
				<span class="h-3 border-l-2 border-dashed border-loss" />
				Floor
			</span>
			<span class="flex items-center gap-1.5">
				<span class="h-3 w-px bg-foreground/50" />
				No Change
			</span>
		</span>
	);
}

/** How the report builds the interval of a change. */
function IntervalMethod({ confidence }: { confidence: number }) {
	return (
		<div class="max-w-104 space-y-3 text-sm">
			<p class={POPOVER_TITLE}>{formatRate(confidence)} Confidence Interval</p>
			<p class="text-muted-foreground">
				The bar spans every change in Mean Score that the attempts do not rule out. It holds
				after any number of attempts.
			</p>
			<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
				<dt class="font-medium">Paired</dt>
				<dd class="text-muted-foreground">
					Each attempt compares the plugin with the baseline of the same attempt.
				</dd>
				<dt class="font-medium">Shared Replies</dt>
				<dd class="text-muted-foreground">
					Cases with one root case share replies. Together they count as one result.
				</dd>
			</dl>
		</div>
	);
}
