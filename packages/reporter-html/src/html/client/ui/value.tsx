import type { JsonValue } from 'type-fest';

import { TONE } from './format.ts';

/** A JSON value, styled by its type; an absent one shows nothing. */
export function Value({ value }: { value: JsonValue | undefined }) {
	if (typeof value === 'undefined') return null;
	if (value === null) return <span class="text-muted-foreground italic">Unset</span>;
	if (typeof value === 'string') {
		return <span class="font-mono">{value}</span>;
	}
	if (typeof value === 'number') {
		return <span class="font-mono">{value}</span>;
	}
	if (typeof value === 'boolean') {
		return <span class={`font-mono ${TONE.neutral}`}>{String(value)}</span>;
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
