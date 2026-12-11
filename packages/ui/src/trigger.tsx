import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

import { TONE } from './tone.ts';

/** How a trigger fared as its badge shows it. */
const TRIGGER = {
	fired: { tone: TONE.positive, icon: 'icon-[lucide--zap]' },
	partial: { tone: TONE.caution, icon: 'icon-[lucide--zap]' },
	silent: { tone: TONE.caution, icon: 'icon-[lucide--zap-off]' },
	unexpected: { tone: TONE.negative, icon: 'icon-[lucide--triangle-alert]' },
};

interface TriggerBadgeProps {
	readonly state: keyof typeof TRIGGER;
	/** A sentence that explains the badge on hover. */
	readonly title?: string;
	readonly children?: JSX.Element;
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
