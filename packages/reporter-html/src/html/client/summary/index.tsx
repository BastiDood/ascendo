import type { Report } from '@ascendo/core';
import { formatCompact, formatDollars } from '@ascendo/format';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { TONE } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { fsum } from 'd3-array';

import { OUTCOME } from '#html/client/ui/marks.ts';

import { kindsOf, sumOf, Usage } from './usage.tsx';

/**
 * What the invocation ran and spent on one strip: the cases, the runs, and their cost. A mean score
 * would mix the roles, which test different hypotheses. The verdicts therefore give the means of each
 * role. The cost adds up only when every kind of session has a price. The tokens add up only within
 * one harness.
 */
export function SummaryStrip({ report }: { report: Report }) {
	const { roles } = report;
	const cases = fsum(roles, ({ plugin }) => plugin.cases);
	const { length: excluded } = roles.flatMap(({ plugin }) => plugin.excluded);

	const { runs } = report;
	const finished = runs.filter(({ status }) => status !== 'interrupted');
	const { length: errored } = finished.filter(({ status }) => status === 'errored');
	const interrupted = runs.length - finished.length;

	const kinds = kindsOf(report);
	const prices = kinds.reduce<number[]>((known, { totals: { costUsd } }) => {
		if (typeof costUsd === 'number') known.push(costUsd);
		return known;
	}, []);
	const priced = prices.length === kinds.length;
	const harnesses = new Set(kinds.map(({ harness }) => harness));
	return (
		<div class="grid grid-cols-3 divide-x overflow-hidden rounded-lg border bg-card whitespace-nowrap lg:auto-cols-fr lg:grid-flow-col">
			<Figure label="Cases" value={String(cases)}>
				{excluded > 0 ? <span class={TONE.caution}>{excluded} Excluded</span> : null}
			</Figure>
			<Figure label="Runs" value={String(finished.length)}>
				<span class="flex gap-1.5">
					{errored > 0 ? (
						<span class={TONE.negative}>
							<Icon
								class={OUTCOME.errored.icon}
								label={
									errored === 1 ? 'One run errored.' : `${errored} runs errored.`
								}
							/>
							{errored}
						</span>
					) : null}
					{interrupted > 0 ? (
						<span class={TONE.caution}>
							<Icon
								class={OUTCOME.interrupted.icon}
								label={
									interrupted === 1
										? 'A stop cut one run off.'
										: `A stop cut ${interrupted} runs off.`
								}
							/>
							{interrupted}
						</span>
					) : null}
				</span>
			</Figure>
			{kinds.length === 0 ? null : (
				<div>
					<Popover
						id="usage"
						wide
						label="Open the usage of each kind of session."
						class="flex h-12 w-full items-center gap-2.5 rounded-none px-3 text-sm leading-none hover:bg-muted/40"
						trigger={
							<>
								<span class="text-muted-foreground">
									{priced ? 'Cost' : 'Usage'}
								</span>
								{priced ? (
									<span class="text-title font-semibold tracking-tight">
										{formatDollars(fsum(prices))}
									</span>
								) : null}
								<span class="ml-auto icon-[lucide--chevron-down] text-muted-foreground" />
							</>
						}
					>
						<Usage report={report} />
					</Popover>
				</div>
			)}
			{harnesses.size === 1 ? (
				<Figure
					label="Tokens"
					value={formatCompact(fsum(kinds, ({ totals }) => sumOf(totals)))}
				/>
			) : null}
		</div>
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
			<span class="text-title font-semibold tracking-tight">{value}</span>
			<span class="ml-auto flex items-center gap-2">{children}</span>
		</div>
	);
}
