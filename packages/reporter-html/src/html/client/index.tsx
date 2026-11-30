import './report.css';
import { hydrate, takeHydrationValue } from '@solidjs/web';

import { islands, propsKey } from './islands.ts';

// A marker whose name this version lacks stays static.
for (const [name, { component: Component, props: schema }] of Object.entries(islands)) {
	for (const element of document.querySelectorAll(`[data-island="${name}"]`)) {
		if (!(element instanceof HTMLElement)) continue;

		const { islandId } = element.dataset;
		if (typeof islandId === 'undefined') continue;

		const taken = takeHydrationValue(propsKey(islandId));
		if (taken?.status !== 'resolved') continue;

		// A plain object, like the props of the island on the server (see `island.tsx`).
		const props = schema.parse(taken.value);
		hydrate(() => <Component {...props} />, element, { renderId: islandId });
	}
}
