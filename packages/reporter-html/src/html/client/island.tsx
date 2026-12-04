import { getHydrationWriter } from '@solidjs/web';
import { Hydration, createUniqueId } from 'solid-js';

import { islands, propsKey, type IslandName, type IslandProps } from './islands.ts';

/**
 * An interactive part of a static page. The marker carries the island and its ID, and Solid serializes
 * its props under that ID, so that the browser script hydrates it with the same props and the same
 * hydration keys. It renders only on the server.
 *
 * Both sides spread the props as a plain object. Any other spread compiles to `mergeProps`, which
 * takes a hydration key, so that a spread on one side only leaves the browser on other keys: it then
 * creates new elements instead of claiming the server markup.
 */
export function Island<K extends IslandName>({ name, props }: { name: K; props: IslandProps<K> }) {
	const id = createUniqueId();
	getHydrationWriter()?.write(propsKey(id), props);

	const { component: Component } = islands[name];
	return (
		<div class="contents" data-island={name} data-island-id={id}>
			<Hydration id={id}>
				<Component {...props} />
			</Hydration>
		</div>
	);
}
