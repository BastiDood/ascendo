import { getHydrationWriter } from '@solidjs/web';
import { Hydration, createUniqueId, createContext, useContext } from 'solid-js';

import { islands, propsKey, type IslandName, type IslandProps } from './islands.ts';

/** Fragments have no browser script to hydrate the server markup. */
export const StaticFragment = createContext(false);

/**
 * An interactive part of a static page. The marker carries the island and its ID. Solid serializes
 * its props under that ID, so that the browser script hydrates it with the same props and the same
 * hydration keys. It renders only on the server.
 *
 * Both sides spread the props as a plain object. Any other spread compiles to `mergeProps`, which
 * takes a hydration key, so that a spread on one side only leaves the browser on other keys: it then
 * creates new elements instead of claiming the server markup.
 */
export function Island<K extends IslandName>({ name, props }: { name: K; props: IslandProps<K> }) {
	const { component: Component } = islands[name];

	if (useContext(StaticFragment)) return <Component {...props} />;

	const id = createUniqueId();
	getHydrationWriter()?.write(propsKey(id), props);

	return (
		<div class="contents" data-island={name} data-island-id={id}>
			<Hydration id={id}>
				<Component {...props} />
			</Hydration>
		</div>
	);
}
