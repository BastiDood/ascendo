import {
	formatCompact,
	formatCount,
	formatChange,
	formatDollarChange,
	formatDollars,
	formatRate,
} from '@ascendo/format';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { axisOf } from './axis.ts';
import { changeText } from './charts.tsx';
import { Panel, PANEL_GRID } from './plot.tsx';

/** Leave space for the dot at each horizontal edge and the quadrant labels above and below. */
const HORIZONTAL_HEADROOM = 1.15;
const VERTICAL_HEADROOM = 1.5;

const signed = new Intl.NumberFormat('en-US', {
	signDisplay: 'exceptZero',
	maximumFractionDigits: 3,
});

type Measure = (typeof MEASURES)[number];
export const MEASURES = ['Cost', 'Tokens', 'Duration', 'Turns'] as const;

interface ShiftView {
	readonly measure: Measure;
	readonly shifts: readonly CaseShift[];
}

/** Each Role selects its own measure without a script. */
export function ShiftPlots({ role, views }: { role: string; views: readonly ShiftView[] }) {
	const initial = views[0]?.measure;
	return (
		<div class={cn(PANEL_GRID, 'group/shift pr-3')}>
			<Show when={views.length > 1}>
				<fieldset
					aria-label="Compare Mean Score by"
					class="col-start-3 flex min-w-0 flex-wrap justify-center justify-self-center gap-0.5 rounded-md bg-muted p-0.5"
				>
					<For each={views}>
						{view => (
							<label class="relative cursor-pointer rounded-sm px-2 py-1 text-center text-muted-foreground @max-[18rem]:px-1 has-checked:bg-popover has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
								<input
									type="radio"
									name={`shift-${role}`}
									value={view.measure}
									checked={view.measure === initial}
									class="absolute inset-0 size-full cursor-pointer opacity-0"
								/>
								{view.measure}
							</label>
						)}
					</For>
				</fieldset>
			</Show>
			<For each={views}>
				{view => (
					<div
						data-measure={view.measure}
						class="contents [&>figure]:col-span-full [&>figure]:grid-cols-subgrid [&>figure]:pr-0 [&>figure]:[container-type:normal] group-has-[input[value=Cost]:checked]/shift:[&:not([data-measure=Cost])]:hidden group-has-[input[value=Tokens]:checked]/shift:[&:not([data-measure=Tokens])]:hidden group-has-[input[value=Duration]:checked]/shift:[&:not([data-measure=Duration])]:hidden group-has-[input[value=Turns]:checked]/shift:[&:not([data-measure=Turns])]:hidden"
					>
						<ShiftPlot {...view} />
					</div>
				)}
			</For>
		</div>
	);
}

/** One dot per Case. Right means more per Attempt. Up means a higher Mean Score. */
export function ShiftPlot({ shifts, measure }: ShiftView) {
	const scale = scaleOf(measure);
	const { minimum, change, less, more } = scale;
	const changes = shifts.map(shift => ({
		shift,
		score: shift.plugin.score - shift.baseline.score,
		value: shift.plugin.value - shift.baseline.value,
	}));
	const extent = Math.max(
		minimum,
		...changes.map(({ value }) => Math.abs(value) * HORIZONTAL_HEADROOM),
	);
	const score = Math.max(0.1, ...changes.map(({ score }) => Math.abs(score) * VERTICAL_HEADROOM));
	const x = axisOf({
		min: -extent,
		max: extent,
		count: 4,
		format: measure === 'Tokens' ? tokenTick : change,
	});
	const y = axisOf({ min: -score, max: score, count: 4, format: formatChange });
	return (
		<Panel
			label={`Change in mean score and mean ${measure.toLowerCase()} per attempt from baseline to plugin for each case.`}
			x={x}
			y={y}
			xLabel={`Change in Mean ${measure} per Attempt`}
			yLabel="Change in Mean Score"
			zero
			marks={() => <Corners less={less} more={more} />}
			points={changes.map(({ shift, score, value }) => {
				let label = `${shift.id}: ${formatChange(score)} score, ${measure.toLowerCase()} ${change(value)} per attempt.`;
				if (typeof shift.breakdown !== 'undefined') {
					for (const { label: category, change } of shift.breakdown) {
						label += ` ${category} ${signed.format(change)}.`;
					}
				}
				return {
					x: value,
					y: score,
					label,
					card: <ShiftCard shift={shift} measure={measure} scale={scale} />,
				};
			})}
		/>
	);
}

type Scale = ReturnType<typeof scaleOf>;

function scaleOf(measure: Measure) {
	switch (measure) {
		case 'Cost':
			return {
				minimum: 0.02,
				format: formatDollars,
				change: formatDollarChange,
				less: 'Cheaper',
				more: 'Pricier',
			};
		case 'Duration':
			return {
				minimum: 0.002,
				format: (value: number) => `${formatCount(value)}s`,
				change: (value: number) => `${signed.format(value)}s`,
				less: 'Faster',
				more: 'Slower',
			};
		case 'Tokens':
		case 'Turns':
			return {
				minimum: measure === 'Tokens' ? 2 : 0.02,
				format: formatCount,
				change: (value: number) => signed.format(value),
				less: `Fewer ${measure}`,
				more: `More ${measure}`,
			};
	}
}

function tokenTick(value: number) {
	const text = formatCompact(value);
	return value > 0 ? `+${text}` : text;
}

function Corners({ less, more }: { less: string; more: string }) {
	return (
		<span class="grid grid-cols-2 grid-rows-2 text-muted-foreground/70 *:p-1.5">
			<span class="bg-gain/15 text-gain">Better &amp; {less}</span>
			<span class="bg-gain/5 text-right">Better &amp; {more}</span>
			<span class="flex items-end bg-loss/5">Worse &amp; {less}</span>
			<span class="flex items-end justify-end bg-loss/15 text-loss">Worse &amp; {more}</span>
		</span>
	);
}

/** A case in its card: both means of each condition and how the plugin changed them. */
function ShiftCard({
	shift: { id, baseline, plugin, breakdown },
	measure,
	scale: { format, change },
}: {
	shift: CaseShift;
	scale: Scale;
	measure: Measure;
}) {
	return (
		<span class="flex flex-col gap-1.5">
			<span class="font-mono font-medium">{id}</span>
			<span class="grid grid-cols-[repeat(4,max-content)] @sm:grid-cols-[repeat(5,max-content)] gap-x-1 gap-y-1">
				<CardRow
					term="Mean Score"
					from={formatRate(baseline.score)}
					to={formatRate(plugin.score)}
					change={
						<span class={changeText(plugin.score - baseline.score)}>
							{formatChange(plugin.score - baseline.score)}
						</span>
					}
				/>
				<CardRow
					term={`Mean ${measure}`}
					from={format(baseline.value)}
					to={format(plugin.value)}
					change={
						<span class={changeText(baseline.value - plugin.value)}>
							{change(plugin.value - baseline.value)}
						</span>
					}
				/>
			</span>
			<Show when={breakdown} keyed>
				{rows => (
					<span class="grid grid-cols-[1fr_auto] gap-x-3 border-t pt-1">
						<For each={rows}>
							{({ label, change }) => (
								<>
									<span class="text-muted-foreground">{label}</span>
									<span class="text-right font-medium">
										{signed.format(change)}
									</span>
								</>
							)}
						</For>
					</span>
				)}
			</Show>
		</span>
	);
}

function CardRow({
	term,
	from,
	to,
	change,
}: {
	term: string;
	from: string;
	to: string;
	change: JSX.Element;
}) {
	return (
		<>
			<span class="col-span-full pr-2 text-muted-foreground @sm:col-span-1">{term}</span>
			<span class="text-right font-medium">{from}</span>
			<span class="text-muted-foreground">{'\u2192'}</span>
			<span class="text-left font-medium">{to}</span>
			<span class="pl-2 font-medium">{change}</span>
		</>
	);
}

/** A case by the mean score and the selected mean per Attempt of each condition. */
export interface CaseShift {
	readonly id: string;
	readonly breakdown?: readonly { readonly label: string; readonly change: number }[];
	readonly baseline: ConditionMeans;
	readonly plugin: ConditionMeans;
}

interface ConditionMeans {
	readonly score: number;
	readonly value: number;
}
