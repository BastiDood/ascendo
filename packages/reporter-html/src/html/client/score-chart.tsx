import { isServer } from '@solidjs/web';
import { barY, createChartScene, defineChart, renderChartSvg } from '@tanstack/charts';
import { mountChart } from '@tanstack/charts/dom';
import { scaleBand } from '@tanstack/charts/scales/band';
import { scaleLinear } from '@tanstack/charts/scales/linear';
import { tooltip } from '@tanstack/charts/tooltip';
import { onSettled } from 'solid-js';
import * as z from 'zod/mini';

/** The props as the marker of the island carries them. */
export const ScoreChartProps = z.object({
	scores: z.readonly(z.array(z.object({ case: z.string(), score: z.number() }))),
});
type ScoreChartProps = z.infer<typeof ScoreChartProps>;

const SIZE = { width: 640, height: 280 };
const LABEL = 'Treatment score by case';

/**
 * The server draws the SVG; the browser adopts it and adds the tooltip. In the browser, the JSX of
 * the host is the claimed element itself.
 */
export function ScoreChart(props: ScoreChartProps) {
	// The browser keeps the server markup during hydration, so it needs no SVG of its own.
	const svg = isServer
		? renderChartSvg(createChartScene(chartOf(props.scores), SIZE), { ariaLabel: LABEL })
		: '';
	const host = <div class="mt-4" innerHTML={svg} />;
	onSettled(() => {
		if (host instanceof HTMLElement) {
			const chart = mountChart(host, {
				definition: chartOf(props.scores),
				...SIZE,
				ariaLabel: LABEL,
			});
			return () => chart.destroy();
		}
	});
	return host;
}

function chartOf(scores: ScoreChartProps['scores']) {
	return defineChart({
		marks: [barY(scores, { x: 'case', y: 'score' })],
		scales: {
			x: { scale: () => scaleBand().padding(0.2) },
			y: { scale: scaleLinear, nice: true, grid: true },
		},
		tooltip,
	});
}
