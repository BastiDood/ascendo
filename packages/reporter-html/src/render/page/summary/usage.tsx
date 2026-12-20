import { formatCompact, formatDollars, formatRate } from '@ascendo/format';
import type { KindTotals, Report } from '@ascendo/reporter';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { fsum, max } from 'd3-array';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

const TOKENS = [
	{ key: 'inputTokens', label: 'Input', fill: 'bg-series-1' },
	{ key: 'cacheReadInputTokens', label: 'Cache Read', fill: 'bg-series-2' },
	{ key: 'cacheCreationInputTokens', label: 'Cache Write', fill: 'bg-series-3' },
	{ key: 'outputTokens', label: 'Output', fill: 'bg-series-4' },
] as const;

/**
 * The tokens and the cost of each kind of session. The length of a bar is its tokens against the kind
 * with the most. Its segments split them by kind of token. The tokens of two harnesses do not add
 * up. The rows of each harness therefore form a facet when the run and the judge differ.
 */
export function Usage({ report }: { report: Report }) {
	const kinds = kindsOf(report);
	const showCost = kinds.some(({ totals }) => typeof totals.costUsd === 'number');
	const largest = max(kinds, ({ totals }) => sumOf(totals)) ?? 0;
	const harnesses = Map.groupBy(kinds, ({ harness }) => harness);
	const faceted = harnesses.size > 1;
	return (
		<div class="overflow-x-auto">
			<table class="w-full text-xs whitespace-nowrap">
				<thead class="text-left text-xs text-muted-foreground">
					<tr class="h-6 border-b">
						<Show when={faceted}>
							<th class="pr-3 font-medium">Harness</th>
						</Show>
						<th class="pr-3 font-medium">Session</th>
						<th colspan={2} class="pr-3 font-medium">
							Tokens
						</th>
						<For each={TOKENS}>
							{({ label, fill }) => (
								<th class="pr-3 text-right font-medium">
									<span class="inline-flex items-center gap-1.5">
										<span class={cn('size-2 rounded-sm', fill)} />
										{label}
									</span>
								</th>
							)}
						</For>
						<Show when={showCost}>
							<th class="text-right font-medium">Cost</th>
						</Show>
					</tr>
				</thead>
				<For each={[...harnesses]}>
					{([harness, members]) => (
						<tbody>
							<For each={members}>
								{({ label, totals }, index) => {
									let cost: string | undefined;
									if (typeof totals.costUsd === 'number') {
										cost = formatDollars(totals.costUsd);
									}

									return (
										<tr class={FACET_ROW}>
											<Show when={faceted && index() === 0}>
												<FacetCell span={members.length}>
													<span class={cn(TONE_NEUTRAL, 'font-mono')}>
														{harness}
													</span>
												</FacetCell>
											</Show>
											<td class="pr-3">{label}</td>
											<td
												class="relative w-full min-w-40 pr-3"
												aria-hidden="true"
											>
												{/* A bar under a twentieth of the longest has no room for the gaps between its segments. */}
												<span
													class={cn(
														'flex h-3 overflow-hidden rounded-xs',
														{
															'gap-px':
																sumOf(totals) / largest >= 0.05,
														},
													)}
													style={{
														width: `${(sumOf(totals) / largest) * 100}%`,
													}}
												>
													{TOKENS.reduce<JSX.Element[]>(
														(segments, { key, label, fill }) => {
															if (totals[key] > 0) {
																segments.push(
																	<Segment
																		kind={label}
																		fill={fill}
																		tokens={totals[key]}
																		share={
																			totals[key] /
																			sumOf(totals)
																		}
																	/>,
																);
															}
															return segments;
														},
														[],
													)}
												</span>
											</td>
											<td class="pr-3 text-right">
												{formatCompact(sumOf(totals))}
											</td>
											<For each={TOKENS}>
												{({ key }) => (
													<td class="pr-3 text-right">
														{formatCompact(totals[key])}
													</td>
												)}
											</For>
											<Show when={showCost}>
												<td class="text-right font-medium">{cost}</td>
											</Show>
										</tr>
									);
								}}
							</For>
						</tbody>
					)}
				</For>
			</table>
		</div>
	);
}

/** Each kind of session that spent tokens together with the harness that ran it. */
export function kindsOf({ cost: { agent, judge, recording }, settings }: Report) {
	return [
		{ label: 'Agents', harness: settings.run.harness, totals: agent },
		{ label: 'Judges', harness: settings.judge.harness, totals: judge },
		{ label: 'Recordings', harness: settings.run.harness, totals: recording },
	].filter(({ totals }) => sumOf(totals) > 0);
}

/** The tokens of one kind of session, across the kinds of tokens. */
export function sumOf(totals: KindTotals) {
	return fsum(TOKENS, ({ key }) => totals[key]);
}

/**
 * A kind of token in a bar; a hover shows its tokens and its share. It grows by its tokens from no
 * width, so that the gaps between the segments take nothing from its share. The bar clips its
 * segments to round its ends. The hover therefore draws its ring inside the segment. Its tooltip
 * takes the cell as its containing block, so the clip leaves it out. The tooltip keeps its static
 * position. The segment centers that position on itself.
 */
function Segment({ kind, fill, tokens, share }: SegmentProps) {
	return (
		<span
			class={cn(
				'group/segment flex min-w-0 basis-0 justify-center hover:ring-2 hover:ring-foreground/60 hover:ring-inset',
				fill,
			)}
			style={{ 'flex-grow': String(tokens) }}
		>
			<span class="invisible absolute bottom-full z-10 flex items-center gap-2 rounded-md border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md group-hover/segment:visible">
				<span class={cn('size-2 rounded-sm', fill)} />
				{kind}
				<span class="font-medium">{formatCompact(tokens)}</span>
				<span class="text-muted-foreground">{formatRate(share)}</span>
			</span>
		</span>
	);
}

interface SegmentProps {
	readonly kind: string;
	readonly fill: string;
	readonly tokens: number;
	/** The share of the tokens of its kind of session. */
	readonly share: number;
}
