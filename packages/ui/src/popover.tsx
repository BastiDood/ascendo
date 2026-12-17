import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

export const POPOVER_HEADING =
	'border-b bg-muted px-3 py-2 text-left text-sm font-semibold text-foreground';
export const POPOVER_TITLE = cn(POPOVER_HEADING, '-mx-3 -mt-3 mb-2');

interface PopoverProps extends ButtonProps {
	readonly children: JSX.Element;
}

/**
 * A native popover. The browser opens it on a click of its trigger and closes it on a click outside
 * or on Escape. It therefore needs no script. It sits below its trigger, or above when the viewport
 * has no room below.
 */
export function Popover({ id, label, class: classes, trigger, children }: PopoverProps) {
	return (
		<>
			<PopoverButton id={id} label={label} class={classes} trigger={trigger} />
			<PopoverPanel id={id}>{children}</PopoverPanel>
		</>
	);
}

interface ButtonProps {
	/** Unique on the page; case and grader IDs may hold any character. */
	readonly id: string;
	readonly label: string;
	/** The classes of the trigger. */
	readonly class: string;
	readonly trigger: JSX.Element;
}

/** The trigger of a popover on its own. It serves where the panel must sit elsewhere in the document. */
export function PopoverButton({ id, label, class: classes, trigger }: ButtonProps) {
	return (
		<button
			type="button"
			popovertarget={encodeURIComponent(id)}
			aria-label={label}
			class={cn('cursor-pointer rounded-sm', classes)}
		>
			{trigger}
		</button>
	);
}

interface PanelProps {
	readonly id: string;
	readonly children: JSX.Element;
}

/**
 * The panel of a popover. Inside a `<summary>`, a click on the panel would fold its section. A
 * trigger there therefore needs its panel outside the summary.
 * The leading spacer scrolls away. Top padding would leave rows visible above a sticky header.
 */
export function PopoverPanel({ id, children }: PanelProps) {
	return (
		<div
			id={encodeURIComponent(id)}
			popover="auto"
			class="inset-auto m-1 w-max flex-col overflow-auto overscroll-contain rounded-lg border bg-popover px-3 pb-3 text-left text-sm font-normal whitespace-normal text-foreground shadow-lg shadow-black/5 before:h-3 before:shrink-0 [position-area:bottom_span-right] [position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline,--popover-across,--popover-centered] open:flex dark:shadow-black/40"
		>
			{children}
		</div>
	);
}
