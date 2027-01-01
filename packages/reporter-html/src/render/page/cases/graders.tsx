import type { GraderChange, GraderComparison } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Change, MetricValues, Shift, SHIFT_GRID, SHIFT_VALUES } from '@ascendo/ui/charts.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_HEADING, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { scoreFill, UnavailableMark } from '@ascendo/ui/score.tsx';
import { TONE_CAUTION } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { ComparisonLabel } from '#render/page/ui/comparison.tsx';
import { COMPARED, PINNED_TO_CURRENT } from '#render/page/ui/labels.ts';
import { PILL_BUTTON } from '#render/page/ui/marks.ts';

import {
	changeSample,
	comparisonOf,
	passBounds,
	passSample,
	meanSample,
	type ComparisonProps,
	type PassRange,
} from './metrics.ts';

interface GraderProps {
	readonly id: string;
	readonly graders: readonly GraderComparison[];
}

export function GraderDots({ graders }: Pick<GraderProps, 'graders'>) {
	return (
		<span class="flex max-w-42 flex-wrap gap-1">
			<For each={graders}>{grader => <GraderDot grader={grader} />}</For>
		</span>
	);
}

const SUBGRID = 'col-span-full grid grid-cols-subgrid';
const singleValue = tv({
	base: 'text-muted-foreground',
	variants: {
		onlyTo: { true: 'col-start-3 justify-self-start', false: 'justify-self-end' },
	},
});

const HISTORY = cn(
	SUBGRID,
	'group-has-[input[value=Baseline]:checked]/history:[&_td:not([data-comparison=Baseline])]:hidden',
	'group-has-[input[value=Plugin]:checked]/history:[&_td:not([data-comparison=Plugin])]:hidden',
	'group-has-[input[value="Plugin_Effect"]:checked]/history:[&_td:not([data-comparison="Plugin_Effect"])]:hidden',
);
const GRADER_ROW = cn(
	SUBGRID,
	'min-h-8 items-center border-t @max-xl/cases:gap-y-2 @max-xl/cases:py-3 @xl/cases:min-h-11',
);
const HEADING =
	'col-span-4 pl-2 text-center @max-xl/cases:col-auto @max-xl/cases:p-0 @xl/cases:pl-5';

type Comparison = (typeof COMPARISONS)[number];
const COMPARISONS = ['Plugin Effect', 'Baseline', 'Plugin'] as const;
const CURRENT = ['This Run'] as const;
const VIEWS = [...CURRENT, 'Changes Since Pin'] as const;

/** Native radio groups keep each Case independent in the static report. */
export function GraderTable({ id, graders }: GraderProps) {
	const comparable = graders.some(({ change }) => typeof change !== 'undefined');
	const history = graders.filter(({ effectChange }) => typeof effectChange !== 'undefined');
	const hasHistory = history.length > 0;
	const views = hasHistory ? VIEWS : CURRENT;
	const [first] = graders;

	return (
		<div class="grader-panel flex min-h-0 flex-col text-xs">
			<Show when={hasHistory}>
				<fieldset
					aria-label="Grader Comparison"
					class="peer mb-2 flex w-fit max-w-full gap-0.5 rounded-md bg-muted p-0.5"
				>
					<For each={views}>
						{view => (
							<label class="relative self-center cursor-pointer rounded-sm px-2 py-1.5 text-center text-muted-foreground has-checked:bg-popover has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
								<input
									type="radio"
									name={id}
									value={view}
									checked={view === 'This Run'}
									class="absolute inset-0 size-full cursor-pointer opacity-0"
								/>
								{view}
							</label>
						)}
					</For>
				</fieldset>
			</Show>
			<For each={views}>
				{view => {
					let rows: readonly GraderComparison[];
					let body: string;
					let visibility: string;
					let heading: JSX.Element;
					let cells: (grader: GraderComparison, index: number) => JSX.Element;
					if (view === 'Changes Since Pin') {
						rows = history;
						heading = (
							<div class="flex flex-wrap items-center gap-3">
								<span>{PINNED_TO_CURRENT}</span>
								<fieldset
									aria-label="Compare with Pin"
									class="flex gap-0.5 rounded-md bg-background p-0.5 text-xs font-normal"
								>
									<For each={COMPARISONS}>
										{comparison => (
											<label class="relative cursor-pointer rounded-sm px-1.5 py-0.5 text-center font-medium text-muted-foreground has-checked:bg-popover has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
												<input
													type="radio"
													name={`history:${id}`}
													value={comparison}
													checked={comparison === 'Plugin Effect'}
													class="absolute inset-0 size-full cursor-pointer opacity-0"
												/>
												{comparison}
											</label>
										)}
									</For>
								</fieldset>
							</div>
						);
						cells = (grader, index) => (
							<For each={COMPARISONS}>
								{comparison => (
									<HistoricalCells
										id={`pass-rate-${comparison}-${index}-${id}`}
										grader={grader}
										comparison={comparison}
									/>
								)}
							</For>
						);
						body = HISTORY;
						visibility = 'peer-has-[label:first-child_input:checked]:hidden';
					} else {
						rows = graders;
						heading = (
							<Show
								when={comparable}
								fallback={
									<span>
										{typeof first?.baseline === 'undefined'
											? 'Plugin'
											: 'Baseline'}
									</span>
								}
							>
								<ComparisonLabel
									title="Plugin Effect"
									scope={view}
									compares={COMPARED}
								/>
							</Show>
						);
						cells = ({ baseline, plugin, change }, index) => (
							<SampleCells
								id={`pass-rate-current-${index}-${id}`}
								from={baseline}
								to={plugin}
								change={change}
							/>
						);
						body = SUBGRID;
						visibility = 'peer-has-[label:last-child_input:checked]:hidden';
					}

					return (
						<section
							data-view={view}
							class={cn('group/history flex min-h-0 flex-col', visibility)}
						>
							<div
								class={cn(
									POPOVER_HEADING,
									'-mx-3 grid items-center @max-xl/cases:[&>span]:flex-wrap @max-xl/cases:[&>span]:gap-2',
									{ '-mt-3': !hasHistory },
								)}
							>
								{heading}
							</div>
							<div class="overflow-auto overscroll-contain">
								<table
									class={cn(
										'[&_td]:grid [&_td]:col-span-4 [&_td]:pl-2 [&_td]:grid-cols-subgrid [&_td]:items-center grid w-max min-w-full grid-cols-[minmax(max-content,1fr)_repeat(8,max-content)] gap-x-0.75 text-right whitespace-nowrap tabular-nums',
										'@max-xl/cases:grid-cols-2 @max-xl/cases:w-auto @max-xl/cases:gap-x-4',
										'@max-xl/cases:[&_td]:col-auto @max-xl/cases:[&_td]:p-0 @max-xl/cases:[&_td]:gap-1 @xl/cases:[&_td]:pl-5',
										'@[22rem]/cases:@max-xl/cases:[&_td]:flex @[22rem]/cases:@max-xl/cases:[&_td]:flex-wrap',
										'@max-[22rem]/cases:[&_td]:grid-cols-[repeat(3,max-content)] @max-[22rem]/cases:[&_td]:justify-center @max-[22rem]/cases:[&_td>:nth-child(4)]:col-span-full @max-[22rem]/cases:[&_td>:nth-child(4)]:justify-self-center',
									)}
								>
									<caption class="sr-only">
										{view} Grader mean scores and pass rates
									</caption>
									<thead class={cn(SUBGRID, 'text-muted-foreground')}>
										<tr
											class={cn(
												SUBGRID,
												'min-h-8 items-center *:font-medium',
											)}
										>
											<th scope="col" class="text-left @max-xl/cases:hidden">
												Grader
											</th>
											<th scope="col" class={HEADING}>
												Mean Score
											</th>
											<th scope="col" class={HEADING}>
												Pass Rate
											</th>
										</tr>
									</thead>
									<tbody class={body}>
										<For each={rows}>
											{(grader, index) => (
												<tr class={GRADER_ROW}>
													<th
														scope="row"
														class="min-w-0 text-left font-normal @max-xl/cases:col-span-full"
													>
														<GraderName grader={grader} />
													</th>
													{cells(grader, index())}
												</tr>
											)}
										</For>
									</tbody>
								</table>
							</div>
						</section>
					);
				}}
			</For>
		</div>
	);
}

function HistoricalCells({
	id,
	grader,
	comparison,
}: {
	id: string;
	grader: GraderComparison;
	comparison: Comparison;
}) {
	const { pinned, sincePin, effectChange } = grader;

	if (comparison !== 'Plugin Effect') {
		const condition = comparison === 'Baseline' ? 'baseline' : 'plugin';
		return (
			<SampleCells
				id={id}
				comparison={comparison}
				from={pinned?.[condition]}
				to={grader[condition]}
				change={sincePin?.[condition]}
			/>
		);
	}

	if (typeof effectChange === 'undefined') return null;

	const { from, to, meanChange, passRateChange } = effectChange;
	return (
		<>
			<td data-comparison={comparison}>
				<Metric
					historical
					from={changeSample(from.meanChange)}
					to={changeSample(to.meanChange)}
					delta={meanChange}
				/>
			</td>
			<td data-comparison={comparison}>
				<Metric
					historical
					from={changeSample(from.passRateChange)}
					to={changeSample(to.passRateChange)}
					delta={passRateChange}
				/>
			</td>
		</>
	);
}

function GraderName({ grader }: { grader: GraderComparison }) {
	return (
		<span class="flex items-center gap-1.5">
			<GraderDot grader={grader} />
			<code class="@max-xl/cases:wrap-anywhere @max-xl/cases:whitespace-normal">
				{grader.id}
			</code>
		</span>
	);
}

function GraderDot({ grader: { id, plugin } }: { grader: GraderComparison }) {
	const { unavailable = 0, runs } = plugin ?? {};
	const sample = meanSample(plugin);
	if (unavailable > 0 && unavailable === runs) {
		const label = `${id} \u00B7 Grader Evidence is Unavailable in ${unavailable} Plugin ${unavailable === 1 ? 'Run' : 'Runs'}.`;
		return (
			<span class="inline-flex" title={label}>
				<UnavailableMark />
				<span class="sr-only">{label}</span>
			</span>
		);
	}

	let fill: string;
	let label: string;
	if (sample === null) {
		fill = 'border border-muted-foreground';
		label = 'No Counted Plugin Runs';
	} else {
		fill = sample.bounded ? 'bg-caution' : scoreFill(sample.value);
		label = `Plugin Mean Score ${sample.text}`;
	}
	if (unavailable > 0) label += ` \u00B7 ${unavailable} Unavailable`;

	return <span title={`${id} · ${label}`} class={cn('size-2.5 shrink-0 rounded-full', fill)} />;
}

function SampleCells({ id, from, to, change, comparison }: SampleCellsProps) {
	const historical = typeof comparison !== 'undefined';
	const bounds = passBounds(from, to, historical);
	let delta: number | undefined;
	if (bounds === null) delta = change?.passRateChange;

	return (
		<>
			<td data-comparison={comparison}>
				<Metric
					historical={historical}
					from={meanSample(from)}
					to={meanSample(to)}
					delta={change?.meanChange}
				/>
			</td>
			<td data-comparison={comparison}>
				<Metric
					historical={historical}
					from={passSample(from)}
					to={passSample(to)}
					delta={delta}
				/>
				<Show when={bounds} keyed>
					{rows => <PassRateDetails id={id} rows={rows} change={change} />}
				</Show>
			</td>
		</>
	);
}

interface PassRateDetailsProps {
	readonly id: string;
	readonly rows: readonly PassRange[];
	readonly change: GraderChange | undefined;
}

function PassRateDetails({ id, rows, change }: PassRateDetailsProps) {
	return (
		<Popover
			id={id}
			label="Show Possible Pass Rates"
			class={cn(PILL_BUTTON, 'col-start-4 ms-1.25 justify-self-stretch @max-xl/cases:ms-0.5')}
			trigger={
				<Badge
					class={cn(TONE_CAUTION, 'w-full justify-center rounded-md px-1 py-1')}
					title="Possible Pass Rates"
				>
					<UnavailableMark />
				</Badge>
			}
		>
			<div class={POPOVER_TITLE}>Possible Pass Rates</div>
			<div class="text-xs tabular-nums">
				<div class="flex flex-wrap gap-2">
					<For each={rows}>
						{({ label, lower, upper }) => (
							<Pill kind={label} tone="neutral">
								<span class="text-muted-foreground">{lower}</span>
								<span
									aria-hidden="true"
									class="icon-[lucide--arrow-right] text-muted-foreground"
								/>
								<span class="sr-only">to</span>
								<span class="font-semibold">{upper}</span>
							</Pill>
						)}
					</For>
				</div>
				<Show when={change} keyed>
					{({ passRateChange }) => (
						<div class="mt-3 flex items-center gap-2 border-t pt-3">
							<Change class="ms-0" delta={passRateChange} />
							<span>Change in Confirmed Pass Rate</span>
						</div>
					)}
				</Show>
			</div>
		</Popover>
	);
}

export function Metric({ delta, track, ...props }: MetricProps) {
	const pair = comparisonOf(props);
	if (pair === null) {
		if (track !== true) return null;
	} else if (!('text' in pair)) {
		const { from, to } = pair;
		if (from.bounded || to.bounded) {
			return (
				<span class="whitespace-nowrap text-caution">
					<MetricValues from={from.text} to={to.text} />
				</span>
			);
		}
		if (track === true) return <Shift from={from.value} to={to.value} change />;

		let badge: JSX.Element;
		if (typeof delta === 'number') {
			badge = <Change class="@max-xl/cases:ms-0.5" delta={delta} />;
		}

		return (
			<>
				<MetricValues from={from.text} to={to.text} />
				{badge}
			</>
		);
	}

	const value = (
		<Show when={pair} keyed>
			{({ text, title, onlyTo }) => (
				<span class={singleValue({ onlyTo })} title={title}>
					<span aria-hidden="true">{text}</span>
					<span class="sr-only">{title}</span>
				</span>
			)}
		</Show>
	);
	return (
		<Show when={track} fallback={value}>
			<div class={SHIFT_GRID}>
				<div aria-hidden="true" class="h-px self-center bg-border @max-case-table:hidden" />
				<span class={SHIFT_VALUES}>{value}</span>
			</div>
		</Show>
	);
}

interface SampleCellsProps {
	readonly id: string;
	readonly comparison?: Comparison;
	readonly from: NonNullable<GraderComparison['pinned']>['baseline'];
	readonly to: GraderComparison['plugin'];
	readonly change: GraderChange | undefined;
}

interface MetricProps extends ComparisonProps {
	readonly delta?: number | undefined;
	readonly track?: boolean;
}
