import type { Report } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { formatCompact, formatDollars, formatChange, formatRate, TONE } from './ui/format.ts';
import { Icon } from './ui/icon.tsx';
import { Popover } from './ui/popover.tsx';
import { Usage } from './usage.tsx';

/** What every session of the invocation cost, across the kinds of sessions. */
export interface Totals {
	readonly cost: number;
	readonly tokens: number;
}

export function totalsOf({ cost: { agent, judge, recording } }: Report) {
	const kinds = [agent, judge, recording];
	return {
		cost: kinds.reduce((total, { costUsd }) => total + (costUsd ?? 0), 0),
		tokens: kinds.reduce(
			(
				total,
				{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens },
			) =>
				total +
				inputTokens +
				outputTokens +
				cacheReadInputTokens +
				cacheCreationInputTokens,
			0,
		),
	} satisfies Totals;
}

/** The figures of the whole report on one strip: the means, the cases, the runs, and their cost. */
export function SummaryStrip({ report, totals }: { report: Report; totals: Totals }) {
	const { runs, summary } = report;
	const { mean, cases, excluded } = summary;
	const finished = runs.filter(({ status }) => status !== 'interrupted');
	const { length: errored } = finished.filter(({ status }) => status === 'errored');
	const interrupted = runs.length - finished.length;
	return (
		<div class="grid grid-cols-3 divide-x overflow-hidden rounded-lg border bg-card whitespace-nowrap lg:auto-cols-fr lg:grid-flow-col">
			<Figure label="Treatment" value={typeof mean === 'undefined' ? '' : formatRate(mean)} />
			{report.mode === 'full' ? (
				<ControlFigure treatment={mean} control={report.baseline.mean} />
			) : null}
			<Figure label="Cases" value={String(cases)}>
				{excluded.length > 0 ? (
					<span class="text-muted-foreground">{excluded.length} Excluded</span>
				) : null}
			</Figure>
			<Figure label="Runs" value={String(finished.length)}>
				<span class="flex gap-1.5">
					{errored > 0 ? (
						<span class={TONE.negative}>
							<Icon
								class="icon-[lucide--circle-x]"
								label={`${errored} runs errored.`}
							/>
							{errored}
						</span>
					) : null}
					{interrupted > 0 ? (
						<span class={TONE.caution}>
							<Icon
								class="icon-[lucide--circle-pause]"
								label={`A stop cut ${interrupted} runs off.`}
							/>
							{interrupted}
						</span>
					) : null}
				</span>
			</Figure>
			<div>
				<Popover
					id="usage"
					wide
					label="Open the cost of each kind of session."
					class="flex h-12 w-full items-center gap-2.5 rounded-none px-3 text-sm leading-none hover:bg-muted/40"
					trigger={
						<>
							<span class="text-muted-foreground">Cost</span>
							<span class="text-[15px] font-semibold tracking-tight">
								{formatDollars(totals.cost)}
							</span>
							<span class="ml-auto icon-[lucide--chevron-down] text-muted-foreground" />
						</>
					}
				>
					<Usage report={report} />
				</Popover>
			</div>
			<Figure label="Tokens" value={formatCompact(totals.tokens)} />
		</div>
	);
}

/** The mean of the control, and how far the treatment lies above it. */
function ControlFigure({
	treatment,
	control,
}: {
	treatment: number | undefined;
	control: number | undefined;
}) {
	return (
		<Figure label="Control" value={typeof control === 'undefined' ? '' : formatRate(control)}>
			{typeof control === 'undefined' || typeof treatment === 'undefined' ? null : (
				<span class="text-gain">{formatChange(treatment - control)}</span>
			)}
		</Figure>
	);
}

function Figure({
	label,
	value,
	children,
}: {
	label: string;
	value: string;
	children?: JSX.Element;
}) {
	return (
		<div class="flex h-12 items-center gap-2.5 px-3 text-sm leading-none">
			<span class="text-muted-foreground">{label}</span>
			<span class="text-[15px] font-semibold tracking-tight">{value}</span>
			<span class="ml-auto flex items-center gap-2">{children}</span>
		</div>
	);
}
