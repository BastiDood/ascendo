import type { Report } from '@ascendo/core';
import { formatCompact, formatDollars } from '@ascendo/format';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { TONE_CAUTION, TONE_NEGATIVE } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { fsum } from 'd3-array';
import { Show } from 'solid-js';

import { OUTCOME_ERRORED_ICON, OUTCOME_INTERRUPTED_ICON } from '#html/client/ui/marks.ts';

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
		<div class="ml-auto flex flex-wrap items-center divide-x whitespace-nowrap">
			<Figure label="Cases" value={String(cases)}>
				<Show when={excluded > 0}>
					<span class={TONE_CAUTION}>{excluded} Excluded</span>
				</Show>
			</Figure>
			<Figure label="Runs" value={String(finished.length)}>
				<span class="flex gap-1.5">
					<Show when={errored > 0}>
						<span class={TONE_NEGATIVE}>
							<Icon
								class={OUTCOME_ERRORED_ICON}
								label={
									errored === 1 ? 'One run errored.' : `${errored} runs errored.`
								}
							/>
							{errored}
						</span>
					</Show>
					<Show when={interrupted > 0}>
						<span class={TONE_CAUTION}>
							<Icon
								class={OUTCOME_INTERRUPTED_ICON}
								label={
									interrupted === 1
										? 'A stop cut one run off.'
										: `A stop cut ${interrupted} runs off.`
								}
							/>
							{interrupted}
						</span>
					</Show>
				</span>
			</Figure>
			<Show when={kinds.length > 0}>
				<div>
					<Popover
						id="usage"
						wide
						label="Open the usage of each kind of session."
						class="flex h-6 items-center gap-1.5 rounded-none px-2 text-xs leading-none hover:bg-muted/40"
						trigger={
							<>
								<span class="text-muted-foreground">
									{priced ? 'Cost' : 'Usage'}
								</span>
								<Show when={priced}>
									<span class="text-sm font-semibold">
										{formatDollars(fsum(prices))}
									</span>
								</Show>
								<span class="icon-[lucide--chevron-down] text-muted-foreground" />
							</>
						}
					>
						<Usage report={report} />
					</Popover>
				</div>
			</Show>
			<Show when={harnesses.size === 1}>
				<Figure
					label="Tokens"
					value={formatCompact(fsum(kinds, ({ totals }) => sumOf(totals)))}
				/>
			</Show>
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
		<div class="flex h-6 items-center gap-1.5 px-2 text-xs leading-none">
			<span class="text-muted-foreground">{label}</span>
			<span class="text-sm font-semibold">{value}</span>
			<span class="ml-auto flex items-center gap-2">{children}</span>
		</div>
	);
}
