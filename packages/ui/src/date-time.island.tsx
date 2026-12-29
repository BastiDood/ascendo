import { isServer } from '@solidjs/web';
import { createMemo } from 'solid-js';

import { island } from './island.tsx';

interface TimestampProps {
	readonly value: string;
}

export const Time = island('timestamp', DateTime, 'span');

export function Timestamp({ value }: TimestampProps) {
	const seconds = isServer
		? Temporal.Instant.from(value).toString({ smallestUnit: 'second' })
		: value;
	return <Time value={seconds} />;
}

/** The static page shows the UTC instant until the browser can format it in local time. */
function DateTime({ value }: TimestampProps) {
	const local = createMemo(
		() => new Date(value).toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }),
		{ ssrSource: 'client', loadingValue: value },
	);
	return <time datetime={value}>{local()}</time>;
}
