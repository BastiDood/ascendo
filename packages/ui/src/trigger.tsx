import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { Badge } from './badge.tsx';
import { PopoverButton, PopoverPanel } from './popover.tsx';
import { TONE_POSITIVE, TONE_CAUTION } from './tone.ts';

export const UNEXPECTED_TRIGGER_ICON = 'icon-[lucide--badge-alert]';

/** How a trigger fared as its badge shows it. */

interface TriggerBadgeProps {
	readonly state: 'fired' | 'partial' | 'silent' | 'unexpected';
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
			class="-mx-1.5 flex h-7 items-center gap-1 justify-self-start px-1.5 hover:bg-muted"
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
				<div class="grid grid-cols-[minmax(max-content,1fr)_max-content] items-center gap-x-4 gap-y-2">
					<For each={results}>
						{({ name, fired, unexpected }) => {
							let state: TriggerBadgeProps['state'];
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
									<code class="text-xs whitespace-nowrap">{name}</code>
									<span class="justify-self-end">
										<TriggerBadge state={state}>
											{label}
											<Show when={runs > 1}>{` ${fired}/${runs}`}</Show>
										</TriggerBadge>
									</span>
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

/** A trigger in the tone and with the icon of how it fared. */
export function TriggerBadge({ state, title, children }: TriggerBadgeProps) {
	const tone = state === 'fired' ? TONE_POSITIVE : TONE_CAUTION;
	const icon = triggerIcon(state);
	return (
		<Badge class={cn(tone, 'font-mono')} title={title} icon={icon}>
			{children}
		</Badge>
	);
}
function triggerIcon(state: TriggerBadgeProps['state']) {
	switch (state) {
		case 'fired':
		case 'partial':
			return 'icon-[lucide--zap]';
		case 'silent':
			return 'icon-[lucide--zap-off]';
		case 'unexpected':
			return UNEXPECTED_TRIGGER_ICON;
	}
}
