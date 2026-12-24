import { formatChange, formatPassCount, formatRate } from '@ascendo/format';

interface PassCount {
	readonly passes: number;
	readonly runs: number;
	readonly unavailable?: number;
}

export function passSample(count?: PassCount) {
	return typeof count === 'undefined' || count.runs === 0
		? null
		: { value: count.passes / count.runs, text: formatPassCount(count) };
}

export interface PassRange {
	readonly label: string;
	readonly lower: string;
	readonly upper: string;
}

/** An Unavailable check adds one possible pass to the confirmed count. */
export function passBounds(
	from: PassCount | undefined,
	to: PassCount | undefined,
	historical = false,
) {
	if (
		(typeof from?.unavailable === 'undefined' || from.unavailable === 0) &&
		(typeof to?.unavailable === 'undefined' || to.unavailable === 0)
	) {
		return null;
	}

	const rows: PassRange[] = [];
	const [left, right] = historical
		? (['Pinned', 'Current'] as const)
		: (['Baseline', 'Plugin'] as const);
	for (const [label, sample] of [
		[left, from],
		[right, to],
	] as const) {
		if (typeof sample === 'undefined' || sample.runs === 0) continue;

		const { passes, runs, unavailable = 0 } = sample;
		rows.push({
			label,
			lower: formatPassCount(sample),
			upper: formatPassCount({ passes: passes + unavailable, runs }),
		});
	}
	return rows;
}

export type MetricSample = ReturnType<typeof scoreSample>;

export const scoreSample = sampleWith(formatRate);
export const changeSample = sampleWith(formatChange);

function sampleWith(format: typeof formatRate) {
	return (value?: number) =>
		typeof value === 'undefined' ? null : { value, text: format(value) };
}

export interface ComparisonProps {
	readonly from: MetricSample;
	readonly to: MetricSample;
	readonly historical?: boolean;
}

/** Identify a lone observation. Keep both values for every complete comparison. */
export function comparisonOf({ from, to, historical = false }: ComparisonProps) {
	if (from === null) {
		return to === null
			? null
			: { text: to.text, title: `${historical ? 'Current' : 'Plugin'} ${to.text}` };
	}
	return to === null
		? { text: from.text, title: `${historical ? 'Pinned' : 'Baseline'} ${from.text}` }
		: { from, to };
}
