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

export const scoreSample = sampleWith(formatRate);
export const changeSample = sampleWith(formatChange);

function sampleWith(format: typeof formatRate) {
	return (value?: number) =>
		typeof value === 'undefined' ? null : { value, text: format(value) };
}

export interface ComparisonProps {
	readonly from: ReturnType<typeof scoreSample>;
	readonly to: ReturnType<typeof scoreSample>;
	readonly historical?: boolean;
}

/** Keep the source and both observations available when a cell shows only one value. */
export function comparisonOf({ from, to, historical = false }: ComparisonProps) {
	let left: string;
	let right: string;
	if (historical) {
		left = 'Pinned';
		right = 'Current';
	} else {
		left = 'Baseline';
		right = 'Plugin';
	}

	if (from === null) {
		return to === null ? null : { text: to.text, title: `${right} ${to.text}` };
	}
	if (to === null) return { text: from.text, title: `${left} ${from.text}` };

	return from.value === 0 && to.value === 1
		? { text: '0', title: `${left} ${from.text}, ${right} ${to.text}` }
		: { from, to };
}
