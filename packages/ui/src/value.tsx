import { For } from 'solid-js';
import { cn } from 'tailwind-variants';
import type { JsonValue } from 'type-fest';

import { Badge } from './badge.tsx';
import { TONE_NEUTRAL } from './tone.ts';

/** A JSON value, styled by its type; an absent or unset one shows nothing. */
export function Value({ value }: { value: JsonValue | undefined }) {
	if (typeof value === 'undefined') return null;
	if (value === null) return null;
	if (typeof value !== 'object') {
		return typeof value === 'boolean' ? (
			<Badge class={cn('font-mono', TONE_NEUTRAL)}>{String(value)}</Badge>
		) : (
			<span class="font-mono">{value}</span>
		);
	}
	return Array.isArray(value) ? (
		<span class="inline-flex *:shrink-0 gap-1">
			<For each={value}>
				{item => (
					<span class="rounded bg-muted px-1">
						<Value value={item} />
					</span>
				)}
			</For>
		</span>
	) : (
		<span class="inline-flex *:shrink-0 gap-x-2">
			<For each={Object.entries(value)}>
				{([key, item]) => (
					<span>
						<span class="font-mono text-muted-foreground">{key}</span>{' '}
						<Value value={item} />
					</span>
				)}
			</For>
		</span>
	);
}
