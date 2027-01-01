import {
	formatChange,
	formatDollars,
	formatPassCount,
	formatRate,
	formatScore,
} from '@ascendo/format';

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

export type MetricSample = Observation | null;
interface Observation {
	readonly value: number;
	readonly text: string;
	readonly bounded?: true;
}

export function meanSample(sample?: {
	readonly mean?: number;
	readonly totalUpper?: number;
	readonly unavailable?: number;
	readonly runs: number;
}): MetricSample {
	if (typeof sample?.mean === 'undefined') return null;

	const { mean, totalUpper, runs, unavailable = 0 } = sample;
	if (typeof totalUpper === 'undefined' && unavailable === 0) return scoreSample(mean);

	const upper =
		typeof totalUpper === 'number' ? totalUpper / runs : Math.min(1, mean + unavailable / runs);
	return { value: mean, text: formatScore(mean, upper), bounded: true };
}

export const scoreSample = sampleWith(formatRate);
export const changeSample = sampleWith(formatChange);
export const costSample = sampleWith(formatDollars);

function sampleWith(format: (value: number) => string) {
	return (value?: number | null) =>
		typeof value === 'number' ? { value, text: format(value) } : null;
}

export interface ComparisonProps {
	readonly from: MetricSample;
	readonly to: MetricSample;
	readonly historical?: boolean;
}

interface LoneObservation {
	/** The reference has no value. */
	readonly onlyTo: boolean;
	readonly text: string;
	readonly title: string;
}

interface CompleteComparison {
	readonly from: Observation;
	readonly to: Observation;
}

/** Identify a lone observation and its side. Keep both values for every complete comparison. */
export function comparisonOf({
	from,
	to,
	historical = false,
}: ComparisonProps): LoneObservation | CompleteComparison | null {
	if (from === null) {
		return to === null
			? null
			: {
					onlyTo: true,
					text: to.text,
					title: `${historical ? 'Current' : 'Plugin'} ${to.text}`,
				};
	}
	return to === null
		? {
				onlyTo: false,
				text: from.text,
				title: `${historical ? 'Pinned' : 'Baseline'} ${from.text}`,
			}
		: { from, to };
}
