import type { Report } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { formatCompact, formatDollars, TONE } from '#html/client/ui/format.ts';
import { Icon } from '#html/client/ui/icon.tsx';
import { OUTCOME } from '#html/client/ui/marks.ts';
import { Popover } from '#html/client/ui/popover.tsx';

import { kindsOf, sumOf, Usage } from './usage.tsx';

/**
 * What the invocation ran and spent on one strip: the cases, the runs, and their cost. A mean score
 * would mix the roles, which test different hypotheses, so the verdicts give the means of each role.
 * The cost adds up only when every kind of session has a price, and the tokens only within one harness.
 */
export function SummaryStrip({ report }: { report: Report }) {
	const { runs, roles } = report;
	const cases = roles.reduce((total, { plugin }) => total + plugin.cases, 0);
	const { length: excluded } = roles.flatMap(({ plugin }) => plugin.excluded);
	const finished = runs.filter(({ status }) => status !== 'interrupted');
	const { length: errored } = finished.filter(({ status }) => status === 'errored');
	const interrupted = runs.length - finished.length;
	const kinds = kindsOf(report);
	const prices = kinds.flatMap(({ totals: { costUsd } }) =>
		typeof costUsd === 'undefined' ? [] : [costUsd],
	);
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
									<span class="text-[15px] font-semibold tracking-tight">
										{formatDollars(
											prices.reduce((total, price) => total + price, 0),
										)}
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
					value={formatCompact(
						kinds.reduce((total, { totals }) => total + sumOf(totals), 0),
					)}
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
			<span class="text-[15px] font-semibold tracking-tight">{value}</span>
			<span class="ml-auto flex items-center gap-2">{children}</span>
		</div>
	);
}
