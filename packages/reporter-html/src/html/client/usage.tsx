import type { Report } from '@ascendo/core';

import { formatCompact, formatDollars, formatRate } from './ui/format.ts';

/** The tokens and the cost of one kind of session. */
type KindTotals = Report['cost']['agent'];

const TOKENS = [
	{ key: 'inputTokens', label: 'Input', fill: 'bg-series-1' },
	{ key: 'cacheReadInputTokens', label: 'Cache Read', fill: 'bg-series-2' },
	{ key: 'cacheCreationInputTokens', label: 'Cache Write', fill: 'bg-series-3' },
	{ key: 'outputTokens', label: 'Output', fill: 'bg-series-4' },
] as const;

/**
 * The tokens and the cost of each kind of session. A bar compares the tokens of the kinds, and its
 * segments split them by kind of token.
 */
export function Usage({ report }: { report: Report }) {
	const {
		cost: { agent, judge, recording },
	} = report;
	const kinds = [
		{ label: 'Agents', totals: agent },
		{ label: 'Judges', totals: judge },
		{ label: 'Recordings', totals: recording },
	].filter(({ totals }) => sumOf(totals) > 0);
	const largest = Math.max(...kinds.map(({ totals }) => sumOf(totals)));
	return (
		<table class="w-full text-sm whitespace-nowrap">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-9 border-b">
					<th class="pr-6 font-medium">Session</th>
					<th colspan={2} class="pr-6 font-medium">
						Tokens
					</th>
					{TOKENS.map(({ label, fill }) => (
						<th class="pr-6 text-right font-medium">
							<span class="inline-flex items-center gap-1.5">
								<span class={`size-2 rounded-sm ${fill}`} />
								{label}
							</span>
						</th>
					))}
					<th class="text-right font-medium">Cost</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border">
				{kinds.map(({ label, totals }) => (
					<tr class="h-10">
						<td class="pr-6">{label}</td>
						<td class="w-full pr-3" aria-hidden="true">
							<span class="block">
								<span
									class="flex h-3 min-w-fit gap-0.5"
									style={{ width: `${(sumOf(totals) / largest) * 100}%` }}
								>
									{TOKENS.flatMap(({ key, label: kind, fill }) =>
										totals[key] > 0
											? [
													<Segment
														kind={kind}
														fill={fill}
														tokens={totals[key]}
														share={totals[key] / sumOf(totals)}
													/>,
												]
											: [],
									)}
								</span>
							</span>
						</td>
						<td class="pr-6 text-right">{formatCompact(sumOf(totals))}</td>
						{TOKENS.map(({ key }) => (
							<td class="pr-6 text-right">{formatCompact(totals[key])}</td>
						))}
						<td class="text-right font-medium">
							{typeof totals.costUsd === 'undefined'
								? null
								: formatDollars(totals.costUsd)}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

interface SegmentProps {
	readonly kind: string;
	readonly fill: string;
	readonly tokens: number;
	/** The share of the tokens of its kind of session. */
	readonly share: number;
}

/** A kind of token in a bar; a hover shows its tokens and its share. */
function Segment({ kind, fill, tokens, share }: SegmentProps) {
	return (
		<span
			class={`group/segment relative min-w-0.5 first:rounded-l-sm last:rounded-r-sm hover:ring-2 hover:ring-foreground/60 ${fill}`}
			style={{ width: `${share * 100}%` }}
		>
			<span class="invisible absolute bottom-full left-1/2 z-10 mb-2 flex -translate-x-1/2 items-center gap-2 rounded-md border bg-popover px-2.5 py-1.5 text-xs whitespace-nowrap shadow-md group-hover/segment:visible">
				<span class={`size-2 rounded-sm ${fill}`} />
				{kind}
				<span class="font-medium">{formatCompact(tokens)}</span>
				<span class="text-muted-foreground">{formatRate(share)}</span>
			</span>
		</span>
	);
}

function sumOf(totals: KindTotals) {
	return TOKENS.reduce((total, { key }) => total + totals[key], 0);
}
