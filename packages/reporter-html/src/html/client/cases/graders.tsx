import type { GraderComparison } from '@ascendo/core';
import { formatRate } from '@ascendo/format';
import { Change, Shift, SHIFT_GRID } from '@ascendo/ui/charts.tsx';
import { scoreFill } from '@ascendo/ui/score.tsx';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { ComparisonLabel } from '#html/client/ui/comparison.tsx';
import { COMPARED, PINNED_TO_CURRENT } from '#html/client/ui/labels.ts';

import {
	changeSample,
	comparisonOf,
	passSample,
	scoreSample,
	type ComparisonProps,
} from './metrics.ts';

interface GraderProps {
	readonly id: string;
	readonly graders: readonly GraderComparison[];
}

export function GraderDots({ graders }: Pick<GraderProps, 'graders'>) {
	return (
		<span class="flex max-w-42 flex-wrap gap-1">
			{graders.map(grader => (
				<GraderDot grader={grader} />
			))}
		</span>
	);
}

const SUBGRID = 'col-span-full grid grid-cols-subgrid';
const HISTORY = cn(
	SUBGRID,
	'group-has-[input[value=Baseline]:checked]/history:[&_td:not([data-comparison=Baseline])]:hidden',
	'group-has-[input[value=Plugin]:checked]/history:[&_td:not([data-comparison=Plugin])]:hidden',
	'group-has-[input[value="Plugin_Effect"]:checked]/history:[&_td:not([data-comparison="Plugin_Effect"])]:hidden',
);
const GRADER_ROW = cn(SUBGRID, 'min-h-8 items-center border-t');
const HEADING = 'col-span-4 pl-2 @max-lg:col-span-3';

const COMPARISONS = ['Plugin Effect', 'Baseline', 'Plugin'] as const;
const VIEWS = ['This Run', 'Change since Pin'] as const;

/** Native radio groups keep each Case independent in the static report. */
export function GraderTable({ id, graders }: GraderProps) {
	const comparable = graders.some(({ meanChange }) => typeof meanChange === 'number');
	const history = graders.filter(({ effectChange }) => typeof effectChange !== 'undefined');
	const hasHistory = history.length > 0;
	const views = hasHistory ? VIEWS : [VIEWS[0]];

	return (
		<div class="@container grid min-h-0 w-152 max-w-full grid-cols-1 has-[>fieldset]:grid-rows-[auto_minmax(0,1fr)] text-xs">
			<Show when={hasHistory}>
				<fieldset
					aria-label="Grader comparison"
					class="peer mb-3 flex gap-0.5 rounded-md bg-muted p-0.5"
				>
					{views.map(view => (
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
					))}
				</fieldset>
			</Show>
			{views.map(view => {
				let rows: readonly GraderComparison[];
				let body: string;
				let visibility: string;
				let heading: JSX.Element;
				let cells: (grader: GraderComparison) => JSX.Element;

				if (view === 'Change since Pin') {
					rows = history;
					heading = (
						<div class="flex flex-wrap items-center justify-between gap-1">
							<span class="font-semibold">{PINNED_TO_CURRENT}</span>
							<fieldset
								aria-label="Compare with Pin"
								class="flex gap-0.5 rounded-md bg-muted p-0.5"
							>
								{COMPARISONS.map(comparison => (
									<label class="relative cursor-pointer rounded-sm px-2 py-1 text-center text-muted-foreground has-checked:bg-popover has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
										<input
											type="radio"
											name={`history:${id}`}
											value={comparison}
											checked={comparison === 'Plugin Effect'}
											class="absolute inset-0 size-full cursor-pointer opacity-0"
										/>
										{comparison}
									</label>
								))}
							</fieldset>
						</div>
					);
					cells = grader =>
						COMPARISONS.map(comparison => (
							<HistoricalCells grader={grader} comparison={comparison} />
						));
					body = HISTORY;
					visibility = 'peer-has-[label:first-child_input:checked]:invisible';
				} else {
					rows = graders;
					heading = (
						<Show
							when={comparable}
							fallback={
								<span class="font-semibold">
									{typeof graders[0]?.baseline === 'undefined'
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
					cells = grader => (
						<SampleCells from={grader.baseline} to={grader.plugin} change={grader} />
					);
					body = SUBGRID;
					visibility = 'peer-has-[label:last-child_input:checked]:invisible';
				}

				return (
					<section
						data-view={view}
						class={cn(
							'group/history flex min-h-0 flex-col @max-lg:[&>span]:flex-wrap @max-lg:[&>span]:gap-1',
							{ 'col-start-1 row-start-2': hasHistory },
							visibility,
						)}
					>
						{heading}
						<div class="@container mt-2 overflow-auto overscroll-contain scrollbar-none">
							<table class="[&_td]:grid [&_td]:col-span-4 [&_td]:pl-2 [&_td]:grid-cols-subgrid [&_td]:items-center @max-lg:[&_td]:col-span-3 @max-lg:[&_td]:gap-y-0.5 @max-lg:[&_td]:py-1 @max-lg:[&_.badge]:col-span-full @max-lg:[&_.badge]:justify-self-end grid w-full grid-cols-[minmax(0,1fr)_repeat(2,max-content_1em_max-content_max-content)] gap-x-0.75 text-right whitespace-nowrap tabular-nums @max-lg:grid-cols-[minmax(0,1fr)_repeat(2,max-content_1em_max-content)] @max-[23rem]:text-[11px]">
								<caption class="sr-only">
									{view} Grader mean scores and pass rates
								</caption>
								<thead
									class={cn(
										SUBGRID,
										'sticky top-0 bg-popover text-muted-foreground',
									)}
								>
									<tr class={cn(SUBGRID, 'min-h-8 items-center *:font-medium')}>
										<th scope="col" class="text-left">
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
									{rows.map(grader => (
										<tr class={GRADER_ROW}>
											<th scope="row" class="min-w-0 text-left font-normal">
												<GraderName grader={grader} />
											</th>
											{cells(grader)}
										</tr>
									))}
								</tbody>
							</table>
						</div>
					</section>
				);
			})}
		</div>
	);
}

function HistoricalCells({
	grader,
	comparison,
}: {
	grader: GraderComparison;
	comparison: (typeof COMPARISONS)[number];
}) {
	const { pinned, sincePin } = grader;
	if (comparison !== 'Plugin Effect') {
		const condition = comparison === 'Baseline' ? 'baseline' : 'plugin';
		return (
			<SampleCells
				comparison={comparison}
				from={pinned?.[condition]}
				to={grader[condition]}
				change={sincePin?.[condition]}
			/>
		);
	}

	return (
		<>
			<td data-comparison={comparison}>
				<Metric
					historical
					from={changeSample(pinned?.meanChange)}
					to={changeSample(grader.meanChange)}
					delta={grader.effectChange?.meanChange}
				/>
			</td>
			<td data-comparison={comparison}>
				<Metric
					historical
					from={changeSample(pinned?.passRateChange)}
					to={changeSample(grader.passRateChange)}
					delta={grader.effectChange?.passRateChange}
				/>
			</td>
		</>
	);
}

function GraderName({ grader }: { grader: GraderComparison }) {
	return (
		<span class="flex items-center gap-1.5">
			<GraderDot grader={grader} />
			<code class="max-w-40 wrap-anywhere whitespace-normal">{grader.id}</code>
		</span>
	);
}

function GraderDot({ grader: { id, plugin } }: { grader: GraderComparison }) {
	const mean = plugin?.mean;
	let fill: string;
	let label: string;
	if (typeof mean === 'undefined') {
		fill = 'border border-muted-foreground';
		label = 'No Completed Plugin Runs';
	} else {
		fill = scoreFill(mean);
		label = `Plugin Mean Score ${formatRate(mean)}`;
	}

	return <span title={`${id} · ${label}`} class={cn('size-2.5 shrink-0 rounded-full', fill)} />;
}

function SampleCells({ from, to, change, comparison }: SampleCellsProps) {
	const historical = typeof comparison !== 'undefined';

	return (
		<>
			<td data-comparison={comparison}>
				<Metric
					historical={historical}
					from={scoreSample(from?.mean)}
					to={scoreSample(to?.mean)}
					delta={change?.meanChange}
				/>
			</td>
			<td data-comparison={comparison}>
				<Metric
					historical={historical}
					from={passSample(from)}
					to={passSample(to)}
					delta={change?.passRateChange}
				/>
			</td>
		</>
	);
}

export function Metric({ delta, track, ...props }: MetricProps) {
	const pair = comparisonOf(props);
	if (pair === null) {
		if (track !== true) return null;
	} else if (!('text' in pair)) {
		const { from, to } = pair;
		return track === true ? (
			<Shift from={from.value} to={to.value} change />
		) : (
			<span class="metric contents">
				<span class="justify-self-end text-muted-foreground">{from.text}</span>
				<span class="justify-self-center text-muted-foreground">{'\u2192'}</span>
				<span class="justify-self-start">{to.text}</span>
				{typeof delta === 'number' ? <Change delta={delta} /> : null}
			</span>
		);
	}
	const onlyTo = props.from === null;
	const value =
		pair === null ? null : (
			<span
				class={cn(
					'text-muted-foreground',
					onlyTo ? 'col-start-3 justify-self-start' : 'justify-self-end',
					{ '@min-[38rem]:col-start-4': onlyTo && track === true },
				)}
				title={pair.title}
			>
				<span aria-hidden="true">{pair.text}</span>
				<span class="sr-only">{pair.title}</span>
			</span>
		);
	return track === true ? (
		<div class={SHIFT_GRID}>
			<div aria-hidden="true" class="h-px w-20 shrink-0 self-center bg-border" />
			{value}
		</div>
	) : (
		value
	);
}

interface SampleCellsProps {
	readonly comparison?: (typeof COMPARISONS)[number];
	readonly from: NonNullable<GraderComparison['pinned']>['baseline'];
	readonly to: GraderComparison['plugin'];
	readonly change: Pick<GraderComparison, 'meanChange' | 'passRateChange'> | undefined;
}

interface MetricProps extends ComparisonProps {
	readonly delta?: number | undefined;
	readonly track?: boolean;
}
