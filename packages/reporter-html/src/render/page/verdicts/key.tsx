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

/** How the report builds the interval of a change: one range spanning every applicable bound. */
function IntervalMethod({ confidence }: { confidence: number }) {
	return (
		<div class="max-w-104 space-y-3 text-sm">
			<p class={POPOVER_TITLE}>{formatRate(confidence)} Confidence Interval</p>
			<p class="text-muted-foreground">
				The bar spans all applicable bounds on the change in Mean Score.
			</p>
			<dl class="grid grid-cols-[auto_1fr] gap-x-4 gap-y-2">
				<dt class="font-medium">
					Paired <i>t</i>
				</dt>
				<dd class="text-muted-foreground">
					When each case starts independently, this measures how much the cases disagree.
				</dd>
				<dt class="font-medium">Newcombe</dt>
				<dd class="text-muted-foreground">
					Over the pooled runs of each condition. It measures the sampling of the runs. It
					stays wide at 0% and 100%.
				</dd>
				<dt class="font-medium">Shared Recordings</dt>
				<dd class="text-muted-foreground">
					When cases share a first turn, a bound across starts replaces the paired
					interval. Each case still counts equally in the mean.
				</dd>
			</dl>
		</div>
	);
}
