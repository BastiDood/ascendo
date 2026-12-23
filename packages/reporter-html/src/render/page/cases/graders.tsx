import { formatChange, formatRate } from '@ascendo/format';
import type { GraderComparison } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Change, Shift, SHIFT_GRID } from '@ascendo/ui/charts.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_HEADING, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { scoreFill, UnavailableMark } from '@ascendo/ui/score.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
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
	scoreSample,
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
const historyPanel = tv({
	base: 'group/history min-h-0',
	variants: {
		hasHistory: {
			true: 'col-start-1 row-start-2 row-end-4 grid grid-rows-subgrid',
			false: 'flex flex-col',
		},
	},
});

const singleValue = tv({
	base: 'text-muted-foreground',
	variants: {
		onlyTo: { true: 'col-start-3 justify-self-start', false: 'justify-self-end' },
		track: { true: '@case-table:col-start-4' },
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
	'min-h-8 items-center border-t @max-xl/detail:gap-y-2 @max-xl/detail:py-3 @xl/detail:min-h-11',
);
const HEADING =
	'col-span-4 pl-2 text-center @max-xl/detail:col-auto @max-xl/detail:p-0 @xl/detail:pl-5';

const COMPARISONS = ['Plugin Effect', 'Baseline', 'Plugin'] as const;
const CURRENT = ['This Run'] as const;
const VIEWS = [...CURRENT, 'Changes Since Pin'] as const;

/** Native radio groups keep each Case independent in the static report. */
export function GraderTable({ id, graders }: GraderProps) {
	const comparable = graders.some(({ meanChange }) => typeof meanChange === 'number');
	const history = graders.filter(({ effectChange }) => typeof effectChange !== 'undefined');
	const hasHistory = history.length > 0;
	const views = hasHistory ? VIEWS : CURRENT;
	const [first] = graders;

	return (
		<div class="grader-panel grid min-h-0 grid-cols-1 has-[>fieldset]:grid-rows-[auto_auto_minmax(0,1fr)] text-xs">
			<Show when={hasHistory}>
				<fieldset
					aria-label="Grader Comparison"
					class="peer mb-2 flex gap-0.5 rounded-md bg-muted p-0.5"
				>
					<For each={views}>
						{view => (
							<label class="relative flex-1 self-center cursor-pointer rounded-sm px-2 py-1.5 text-center text-muted-foreground has-checked:bg-popover has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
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
							<div class="flex flex-wrap items-center justify-between gap-1">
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
						visibility = 'peer-has-[label:first-child_input:checked]:invisible';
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
									compact
									title="Plugin Effect"
									scope={view}
									compares={COMPARED}
								/>
							</Show>
						);
						cells = (grader, index) => (
							<SampleCells
								id={`pass-rate-current-${index}-${id}`}
								from={grader.baseline}
								to={grader.plugin}
								change={grader}
							/>
						);
						body = SUBGRID;
						visibility = 'peer-has-[label:last-child_input:checked]:invisible';
					}

					return (
						<section
							data-view={view}
							class={historyPanel({ hasHistory, class: visibility })}
						>
							<div
								class={cn(
									POPOVER_HEADING,
									'-mx-3 grid items-center @max-xl/detail:[&>span]:flex-wrap @max-xl/detail:[&>span]:gap-2',
									{ '-mt-3': !hasHistory },
								)}
							>
								{heading}
							</div>
							<div class="overflow-auto overscroll-contain">
								<table
									class={cn(
										'[&_td]:grid [&_td]:col-span-4 [&_td]:pl-2 [&_td]:grid-cols-subgrid [&_td]:items-center grid w-full min-w-min grid-cols-[minmax(6rem,1fr)_repeat(2,max-content_1em_max-content_max-content)] gap-x-0.75 text-right whitespace-nowrap tabular-nums',
										'@max-xl/detail:grid-cols-2 @max-xl/detail:min-w-0 @max-xl/detail:gap-x-4',
										'@max-xl/detail:[&_td]:col-auto @max-xl/detail:[&_td]:flex @max-xl/detail:[&_td]:flex-wrap @max-xl/detail:[&_td]:p-0 @max-xl/detail:[&_td]:gap-1 @xl/detail:[&_td]:pl-5',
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
											<th scope="col" class="text-left @max-xl/detail:hidden">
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
														class="min-w-0 text-left font-normal @max-xl/detail:col-span-full"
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
	comparison: (typeof COMPARISONS)[number];
}) {
	const { pinned, sincePin } = grader;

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

	const { effectChange } = grader;
	const { meanChange: pinnedMean, passRateChange: pinnedRate } = pinned ?? {};
	const { meanChange: meanDelta, passRateChange: rateDelta } = effectChange ?? {};
	return (
		<>
			<td data-comparison={comparison}>
				<Metric
					historical
					from={changeSample(pinnedMean)}
					to={changeSample(grader.meanChange)}
					delta={meanDelta}
				/>
			</td>
			<td data-comparison={comparison}>
				<Metric
					historical
					from={changeSample(pinnedRate)}
					to={changeSample(grader.passRateChange)}
					delta={rateDelta}
				/>
			</td>
		</>
	);
}

function GraderName({ grader }: { grader: GraderComparison }) {
	return (
		<span class="flex items-center gap-1.5">
			<GraderDot grader={grader} />
			<code class="max-w-40 @max-xl/detail:max-w-none wrap-anywhere whitespace-normal">
				{grader.id}
			</code>
		</span>
	);
}

function GraderDot({ grader: { id, plugin } }: { grader: GraderComparison }) {
	const { mean, unavailable = 0, runs } = plugin ?? {};
	if (unavailable > 0 && unavailable === runs) {
		const label = `${id} \u00B7 Check Evidence Unavailable in ${unavailable} Plugin Runs`;
		return (
			<span class="inline-flex" title={label}>
				<UnavailableMark />
				<span class="sr-only">{label}</span>
			</span>
		);
	}

	let fill: string;
	let label: string;
	if (typeof mean === 'undefined') {
		fill = 'border border-muted-foreground';
		label = 'No Completed Plugin Runs';
	} else {
		fill = scoreFill(mean);
		label = `Plugin Mean Score ${formatRate(mean)}`;
	}
	if (unavailable > 0) label += ` \u00B7 ${unavailable} Unavailable`;

	return <span title={`${id} · ${label}`} class={cn('size-2.5 shrink-0 rounded-full', fill)} />;
}

function SampleCells({ id, from, to, change, comparison }: SampleCellsProps) {
	const historical = typeof comparison !== 'undefined';
	const { meanChange, passRateChange } = change ?? {};
	const bounds = passBounds(from, to, historical);
	let delta: number | undefined;
	if (bounds === null) delta = passRateChange;

	return (
		<>
			<td data-comparison={comparison}>
				<Metric
					historical={historical}
					from={scoreSample(from?.mean)}
					to={scoreSample(to?.mean)}
					delta={meanChange}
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
					{rows => (
						<PassRateDetails id={id} rows={rows} passRateChange={passRateChange} />
					)}
				</Show>
			</td>
		</>
	);
}

interface PassRateDetailsProps {
	readonly id: string;
	readonly rows: readonly PassRange[];
	readonly passRateChange: number | undefined;
}

function PassRateDetails({ id, rows, passRateChange }: PassRateDetailsProps) {
	return (
		<Popover
			id={id}
			label="Show Possible Pass Rates"
			class={cn(
				PILL_BUTTON,
				'col-start-4 ms-1.25 justify-self-stretch @max-xl/detail:ms-0.5',
			)}
			trigger={
				<Badge
					class={cn(TONE_NEUTRAL, 'w-full justify-center rounded-md px-1 py-1')}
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
				<Show
					when={typeof passRateChange === 'undefined' ? null : { delta: passRateChange }}
					keyed
				>
					{change => (
						<div class="mt-3 flex items-center justify-between gap-6 border-t pt-3">
							<span>Change in Confirmed Pass Rate</span>

							<Change {...change} />
						</div>
					)}
				</Show>
			</div>
		</Popover>
	);
}

export function Metric({ delta, track, format = formatChange, ...props }: MetricProps) {
	const pair = comparisonOf(props);
	if (pair === null) {
		if (track !== true) return null;
	} else if (!('text' in pair)) {
		const { from, to } = pair;

		if (track === true) return <Shift from={from.value} to={to.value} change />;

		let badge: JSX.Element;
		if (typeof delta === 'number') {
			badge = <Change class="@max-xl/detail:ms-0.5" delta={delta} format={format} />;
		}

		return (
			<>
				<span class="justify-self-end text-muted-foreground">{from.text}</span>
				<span class="justify-self-center text-muted-foreground">{'\u2192'}</span>
				<span class="justify-self-start">{to.text}</span>
				{badge}
			</>
		);
	}

	const onlyTo = props.from === null;
	const value = (
		<Show when={pair} keyed>
			{({ text, title }) => (
				<span
					class={singleValue({ onlyTo, track: onlyTo && track === true })}
					title={title}
				>
					<span aria-hidden="true">{text}</span>
					<span class="sr-only">{title}</span>
				</span>
			)}
		</Show>
	);
	return (
		<Show when={track} fallback={value}>
			<div class={SHIFT_GRID}>
				<div
					aria-hidden="true"
					class="h-px w-20 shrink-0 self-center bg-border @max-case-table:hidden"
				/>
				{value}
			</div>
		</Show>
	);
}

interface SampleCellsProps {
	readonly id: string;
	readonly comparison?: (typeof COMPARISONS)[number];
	readonly from: NonNullable<GraderComparison['pinned']>['baseline'];
	readonly to: GraderComparison['plugin'];
	readonly change: Pick<GraderComparison, 'meanChange' | 'passRateChange'> | undefined;
}

interface MetricProps extends ComparisonProps {
	readonly format?: typeof formatChange;
	readonly delta?: number | undefined;
	readonly track?: boolean;
}
