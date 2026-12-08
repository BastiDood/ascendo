import type * as z from 'zod/mini';

import { DateTime, DateTimeProps } from './date-time.tsx';

/** Every island by its name in the page markup together with the schema of its props. */
export const islands = { dateTime: { component: DateTime, props: DateTimeProps } };

export type IslandName = keyof typeof islands;

/** The props of an island as its schema parses them. */
export type IslandProps<K extends IslandName> = z.infer<(typeof islands)[K]['props']>;

/** The props of an island travel in the hydration registry of Solid under its ID. */
export function propsKey(id: string) {
	return `ascendo:${id}`;
}
