import { formatCount } from '@ascendo/format';
import { knownTotal, type Report } from '@ascendo/reporter';
import { fsum } from 'd3-array';

import { alignedWidths, prepareTable, type Cell, type Paint } from './table.ts';

/**
 * The tokens of each kind of session that spent any. Each harness that ran a kind gets one table. The
 * judge votes can run on another harness than the agents. The tokens of two
 * harnesses do not add up. Each harness therefore has its own total, when it has more than one row.
 * An unknown cost stays blank. The cost keeps four decimals because tokens are billed per million.
 */
export function usageLines({ cost: { agent, judge }, settings }: Report, paint: Paint) {
	const kinds = [
		{ label: 'Agents', harness: settings.run.harness, totals: agent },
		{ label: 'Judges', harness: settings.judge.harness, totals: judge },
	].filter(({ totals }) => hasSpent(totals));

	const facets = Map.groupBy(kinds, ({ harness }) => harness)
		.entries()
		.toArray()
		.map(([harness, members]) => {
			const rows = members.map(({ label, totals }) => usageRow(label, totals, false));
			if (members.length > 1) {
				rows.push(usageRow('Total', totalOf(members.map(({ totals }) => totals)), true));
			}

			const table = prepareTable({
				header: ['Sessions', 'Input', 'Cache Read', 'Cache Write', 'Output', 'Cost'],
				numeric: [false, true, true, true, true, true],
				rows,
			});
			return { harness, table };
		});

	const widths = alignedWidths(
		6,
		facets.values().map(({ table }) => table.widths),
	);
	const lines: string[] = [];
	for (const { harness, table } of facets) {
		if (lines.length > 0) lines.push('');
		lines.push(
			`${paint('bold', 'Usage')}${paint('dim', ` · \`${harness}\``)}`,
			...table.render(paint, widths),
		);
	}
	return lines;
}

function hasSpent({ costUsd, ...tokens }: KindTotals) {
	return (
		(typeof costUsd !== 'undefined' && costUsd > 0) ||
		Object.values(tokens).some(value => value > 0)
	);
}

function usageRow(label: string, totals: KindTotals, bold: boolean) {
	return [
		label,
		formatCount(totals.inputTokens),
		formatCount(totals.cacheReadInputTokens),
		formatCount(totals.cacheCreationInputTokens),
		formatCount(totals.outputTokens),
		costText(totals),
	].map(text => (bold ? ({ text, format: 'bold' } satisfies Cell) : { text }));
}

function costText({ costUsd }: KindTotals) {
	return typeof costUsd === 'undefined' ? '' : `$${costUsd.toFixed(4)}`;
}

/** A kind without a cost leaves the total cost unknown, so that the total never understates it. */
function totalOf(kinds: readonly KindTotals[]) {
	const tokens = {
		inputTokens: fsum(kinds, ({ inputTokens }) => inputTokens),
		outputTokens: fsum(kinds, ({ outputTokens }) => outputTokens),
		cacheReadInputTokens: fsum(kinds, ({ cacheReadInputTokens }) => cacheReadInputTokens),
		cacheCreationInputTokens: fsum(
			kinds,
			({ cacheCreationInputTokens }) => cacheCreationInputTokens,
		),
	};
	const costUsd = knownTotal(kinds.values().map(({ costUsd }) => costUsd));
	return typeof costUsd === 'undefined' ? tokens : { ...tokens, costUsd };
}

type KindTotals = Report['cost']['agent'];
