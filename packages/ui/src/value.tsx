import { cn } from 'tailwind-variants';
import type { JsonValue } from 'type-fest';

import { TONE_NEUTRAL } from './tone.ts';

/** A JSON value, styled by its type; an absent or unset one shows nothing. */
export function Value({ value }: { value: JsonValue | undefined }) {
	if (typeof value === 'undefined') return null;
	if (value === null) return null;
	if (typeof value === 'string' || typeof value === 'number') {
		return <span class="font-mono">{value}</span>;
	}
	if (typeof value === 'boolean') {
		return <span class={cn('font-mono', TONE_NEUTRAL)}>{String(value)}</span>;
	}
	return Array.isArray(value) ? (
		<span class="inline-flex flex-wrap gap-1">
			{value.map(item => (
				<span class="rounded bg-muted px-1">
					<Value value={item} />
				</span>
			))}
		</span>
	) : (
		<span class="inline-flex flex-wrap gap-x-2">
			{Object.entries(value).map(([key, item]) => (
				<span>
					<span class="font-mono text-muted-foreground">{key}</span>{' '}
					<Value value={item} />
				</span>
			))}
		</span>
	);
}
