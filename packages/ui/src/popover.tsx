import type { JSX } from '@solidjs/web';
import { cn, tv } from 'tailwind-variants';

export const POPOVER_HEADING =
	'border-b bg-muted px-3 py-2 text-left text-sm font-semibold text-balance text-foreground';
export const POPOVER_TITLE = cn(POPOVER_HEADING, 'popover-title');

interface PopoverProps extends ButtonProps {
	readonly placement?: Placement;
	readonly panelClass?: string;
	readonly children: JSX.Element;
}

/**
 * A native popover. The browser opens it on a click of its trigger and closes it on a click outside
 * or on Escape. It therefore needs no script. Placement falls back when the viewport has too little room.
 */
export function Popover({
	id,
	label,
	class: classes,
	panelClass,
	placement,
	trigger,
	children,
}: PopoverProps) {
	return (
		<>
			<PopoverButton id={id} label={label} class={classes} trigger={trigger} />
			<PopoverPanel id={id} class={panelClass} placement={placement}>
				{children}
			</PopoverPanel>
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

type Placement = keyof typeof panel.variants.placement;
const panel = tv({
	base: cn(
		'inset-auto m-1 flex-col overflow-auto overscroll-contain open:flex',
		'rounded-lg border bg-popover px-3 pb-3 text-left text-sm font-normal whitespace-normal text-foreground',
		'shadow-lg shadow-black/5 dark:shadow-black/40 backdrop:pointer-events-none backdrop:bg-black/14',
		'before:h-3 before:shrink-0 *:shrink-0',
		'[&_.popover-title]:-mx-3 [&_.popover-title]:-mt-3 [&_.popover-title]:mb-2',
		'[position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline,--popover-across,--popover-centered]',
	),
	variants: {
		placement: {
			below: 'w-max [position-area:bottom_span-right]',
			beside: 'w-max [position-area:right_span-bottom]',
			across: 'w-auto max-w-none justify-self-stretch [position-area:bottom_span-all]',
		},
	},
	defaultVariants: { placement: 'below' },
});

interface PanelProps {
	readonly placement?: Placement | undefined;
	readonly class?: string | undefined;
	readonly id: string;
	readonly children: JSX.Element;
}

/**
 * The panel of a popover. Inside a `<summary>`, a click on the panel would fold its section. A
 * trigger there therefore needs its panel outside the summary.
 * The leading spacer scrolls away. Top padding would leave rows visible above a sticky header.
 */
export function PopoverPanel({ id, class: classes, placement, children }: PanelProps) {
	return (
		<div
			id={encodeURIComponent(id)}
			popover="auto"
			class={panel({ placement, class: classes })}
		>
			{children}
		</div>
	);
}
