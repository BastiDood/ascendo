import './report.css';
import { hydrate, takeHydrationValue } from '@solidjs/web';

import { islands, propsKey } from './islands.ts';

// A marker whose name this version lacks stays static. The server writes every marker as an element
// with its ID and its props (see `island.tsx`). A marker without them is therefore a defect.
for (const [name, { component: Component, props: schema }] of Object.entries(islands)) {
	for (const element of document.querySelectorAll(`[data-island="${name}"]`)) {
		if (!(element instanceof HTMLElement)) {
			throw new TypeError(`The marker of the island ${name} is not an HTML element.`);
		}

		const { islandId } = element.dataset;
		if (typeof islandId === 'undefined') {
			throw new TypeError(`The marker of the island ${name} has no ID.`);
		}

		const taken = takeHydrationValue(propsKey(islandId));
		if (taken?.status !== 'resolved') {
			throw new TypeError(`The island ${islandId} has no props.`);
		}

		// A plain object like the props of the island on the server (see `island.tsx`).
		const props = schema.parse(taken.value);
		hydrate(() => <Component {...props} />, element, { renderId: islandId });
	}
}
