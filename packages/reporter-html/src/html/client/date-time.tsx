import { createMemo } from 'solid-js';
import * as z from 'zod/mini';

/** The props as the marker of the island carries them. */
export const DateTimeProps = z.object({ value: z.iso.datetime() });
type DateTimeProps = z.infer<typeof DateTimeProps>;

/** The server knows no reader. It therefore writes UTC and says so. */
const UTC = new Intl.DateTimeFormat('en-US', {
	dateStyle: 'medium',
	timeStyle: 'short',
	timeZone: 'UTC',
});

/** The locale and the time zone of the reader. The zone is named because the server shows UTC. */
const LOCAL = new Intl.DateTimeFormat([], {
	year: 'numeric',
	month: 'short',
	day: 'numeric',
	hour: 'numeric',
	minute: '2-digit',
	timeZoneName: 'short',
});

/**
 * A point in time. The server knows neither the locale nor the time zone of the reader. The server
 * and the hydrating browser therefore render UTC. Only after hydration does the browser compute the
 * local time. The browser bundles this module. It therefore imports nothing that needs Node.
 */
export function DateTime({ value }: DateTimeProps) {
	const date = new Date(value);
	const text = createMemo(() => LOCAL.format(date), {
		ssrSource: 'client',
		loadingValue: `${UTC.format(date)} UTC`,
	});
	return <time datetime={value}>{text()}</time>;
}
