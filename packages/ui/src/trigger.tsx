import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { tv } from 'tailwind-variants';

import { Badge } from './badge.tsx';
import { PopoverButton, PopoverPanel } from './popover.tsx';
import { TONE_POSITIVE, TONE_CAUTION } from './tone.ts';

export const UNEXPECTED_TRIGGER_ICON = 'icon-[lucide--badge-alert]';

/** How a trigger fared as its badge shows it. */
interface TriggerBadgeProps {
	readonly state: TriggerState;
	/** A sentence that explains the badge on hover. */
	readonly title?: string;
	readonly children?: JSX.Element;
}

interface Firing {
	readonly fired: number;
	readonly unexpected?: boolean;
}

interface TriggerResult extends Firing {
	readonly name: string;
}

interface TriggerProps {
	readonly id: string;
	readonly results: readonly TriggerResult[];
	/** One for a single attempt. */
	readonly runs: number;
}

export function TriggerButton({ id, results, runs }: TriggerProps) {
	if (results.length === 0) return <span />;

	const totals = triggerTotals(runs, results);
	const { expected, fired, unexpected } = totals;
	const label = [`Open triggers. ${fired} of ${expected} expected firings.`];
	if (unexpected > 0) label.push(`${unexpected} unexpected.`);

	return (
		<PopoverButton
			id={id}
			label={label.join(' ')}
			class="flex h-7 items-center gap-1 px-1.5 hover:bg-muted"
			trigger={
				<>
					<TriggerSummary {...totals} />
					<span class="icon-[lucide--chevron-down] text-muted-foreground" />
				</>
			}
		/>
	);
}

export type TriggerTotals = ReturnType<typeof triggerTotals>;

/** Unexpected firings never offset a miss. */
export function triggerTotals(runs: number, results: Iterable<Firing>) {
	let expected = 0;
	let fired = 0;
	let unexpected = 0;
	for (const result of results) {
		if (result.unexpected === true) {
			unexpected += result.fired;
		} else {
			expected += runs;
			fired += result.fired;
		}
	}

	return { expected, fired, unexpected };
}

export function TriggerSummary({ expected, fired, unexpected }: TriggerTotals) {
	return (
		<>
			<Show when={expected > 0}>
				<TriggerBadge state={firingState(fired, expected)}>
					{fired}/{expected}
				</TriggerBadge>
			</Show>
			<Show when={unexpected > 0}>
				<TriggerBadge state="unexpected" title="Unexpected Trigger">
					{unexpected}
				</TriggerBadge>
			</Show>
		</>
	);
}

interface TriggerPanelProps extends TriggerProps {
	readonly placement?: 'beside';
}

/** The panel sits outside the summary so a click in it leaves the case open or folded. */
export function TriggerPanel({ id, results, runs, placement }: TriggerPanelProps) {
	return (
		<Show when={results.length > 0}>
			<PopoverPanel id={id} placement={placement}>
				<div class="grid grid-cols-[max-content_minmax(max-content,1fr)] items-center justify-items-start gap-2">
					<For each={results}>
						{({ name, fired, unexpected }) => {
							let state: TriggerState;
							let label: string;
							if (unexpected === true) {
								state = 'unexpected';
								label = 'Unexpected';
							} else {
								state = firingState(fired, runs);
								label = fired === 0 && runs === 1 ? 'Missed' : 'Fired';
							}

							return (
								<>
									<TriggerBadge state={state}>
										{label}
										<Show when={runs > 1}>{` ${fired}/${runs}`}</Show>
									</TriggerBadge>
									<code class="text-xs whitespace-nowrap">{name}</code>
								</>
							);
						}}
					</For>
				</div>
			</PopoverPanel>
		</Show>
	);
}

export function firingState(fired: number, expected: number) {
	if (fired === expected) return 'fired';
	return fired === 0 ? 'silent' : 'partial';
}

type TriggerState = keyof typeof triggerStyle.variants.state;
const triggerStyle = tv({
	slots: { badge: 'font-mono', icon: '' },
	variants: {
		state: {
			fired: { badge: TONE_POSITIVE, icon: 'icon-[lucide--zap]' },
			partial: { badge: TONE_CAUTION, icon: 'icon-[lucide--zap]' },
			silent: { badge: TONE_CAUTION, icon: 'icon-[lucide--zap-off]' },
			unexpected: { badge: TONE_CAUTION, icon: UNEXPECTED_TRIGGER_ICON },
		},
	},
});

export function TriggerBadge({ state, title, children }: TriggerBadgeProps) {
	const { badge, icon } = triggerStyle({ state });
	return (
		<Badge class={badge()} title={title} icon={icon()}>
			{children}
		</Badge>
	);
}
