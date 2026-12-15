import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { PopoverButton, PopoverPanel } from './popover.tsx';
import { TONE_POSITIVE, TONE_CAUTION, TONE_NEGATIVE } from './tone.ts';

/** How a trigger fared as its badge shows it. */
const TRIGGER = {
	fired: { tone: TONE_POSITIVE, icon: 'icon-[lucide--zap]' },
	partial: { tone: TONE_CAUTION, icon: 'icon-[lucide--zap]' },
	silent: { tone: TONE_CAUTION, icon: 'icon-[lucide--zap-off]' },
	unexpected: { tone: TONE_NEGATIVE, icon: 'icon-[lucide--triangle-alert]' },
};

interface TriggerBadgeProps {
	readonly state: keyof typeof TRIGGER;
	/** A sentence that explains the badge on hover. */
	readonly title?: string;
	readonly children?: JSX.Element;
}

interface TriggerResult {
	readonly name: string;
	readonly fired: number;
	readonly unexpected?: true;
}

interface TriggerProps {
	readonly id: string;
	readonly results: readonly TriggerResult[];
	/** One for a single attempt. */
	readonly runs: number;
}

/** The share of expected firings across runs. Unexpected firings never offset a miss. */
export function TriggerButton({ id, results, runs }: TriggerProps) {
	if (results.length === 0) return <span />;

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
	const label = [`Open triggers. ${fired} of ${expected} expected firings.`];
	if (unexpected > 0) label.push(`${unexpected} unexpected.`);
	return (
		<PopoverButton
			id={id}
			label={label.join(' ')}
			class="-mx-1.5 flex h-7 items-center gap-1 justify-self-start px-1.5 hover:bg-muted"
			trigger={
				<>
					<Show when={expected !== 0}>
						<TriggerBadge state={firingState(fired, expected)}>
							{fired}/{expected}
						</TriggerBadge>
					</Show>
					<Show when={unexpected !== 0}>
						<TriggerBadge state="unexpected">{unexpected}</TriggerBadge>
					</Show>
					<span class="icon-[lucide--chevron-down] text-muted-foreground" />
				</>
			}
		/>
	);
}

/** The panel sits outside the summary so a click in it leaves the case open or folded. */
export function TriggerPanel({ id, results, runs }: TriggerProps) {
	return (
		<Show when={results.length > 0}>
			<PopoverPanel id={id}>
				<div class="grid max-w-lg grid-cols-[1fr_auto] items-center gap-x-4 gap-y-2">
					{results.map(({ name, fired, unexpected }) => {
						const state = unexpected === true ? 'unexpected' : firingState(fired, runs);
						const label = fired === 0 && runs === 1 ? 'Missed' : 'Fired';
						return (
							<>
								<code class="text-xs wrap-anywhere">{name}</code>
								<span class="justify-self-end">
									<TriggerBadge state={state}>
										{unexpected === true ? 'Unexpected' : label}
										{runs > 1 ? ` ${fired}/${runs}` : null}
									</TriggerBadge>
								</span>
							</>
						);
					})}
				</div>
			</PopoverPanel>
		</Show>
	);
}

/** A trigger in the tone and with the icon of how it fared. */
export function TriggerBadge({ state, title, children }: TriggerBadgeProps) {
	const { tone, icon } = TRIGGER[state];
	return (
		<span class={cn(tone, 'font-mono')} title={title}>
			<span class={icon} />
			{children}
		</span>
	);
}

function firingState(fired: number, expected: number) {
	if (fired === expected) return 'fired';
	return fired === 0 ? 'silent' : 'partial';
}
