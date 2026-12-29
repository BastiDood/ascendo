import '#render/report.css';
import { CurveReadings } from '@ascendo/ui/curve-readings.island.tsx';
import { Time } from '@ascendo/ui/date-time.island.tsx';
import type { Island } from '@ascendo/ui/island.tsx';
import { hydrate, takeHydrationValue } from '@solidjs/web';
import { createComponent } from 'solid-js';

hydrateIslands(Time);
hydrateIslands(CurveReadings);

function hydrateIslands<Props extends Record<keyof Props, unknown>>(View: Island<Props>) {
	for (const host of document.querySelectorAll<HTMLElement>(View.selector)) {
		const data = takeHydrationValue<Props>(host.id);
		if (data?.status !== 'resolved') continue;

		hydrate(() => createComponent(View, data.value), host, { renderId: host.id });
	}
}
