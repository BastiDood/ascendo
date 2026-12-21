import { formatChange, formatPassCount, formatRate } from '@ascendo/format';

interface PassCount {
	readonly passes: number;
	readonly runs: number;
}

export function passSample(count?: PassCount) {
	return typeof count !== 'undefined' && count.runs > 0
		? { value: count.passes / count.runs, text: formatPassCount(count) }
		: null;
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
