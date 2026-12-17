import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

interface PopoverProps extends ButtonProps {
	/** Spans the viewport below its trigger as a wide table needs. */
	readonly wide?: true;
	readonly children: JSX.Element;
}

/**
 * A native popover. The browser opens it on a click of its trigger and closes it on a click outside
 * or on Escape. It therefore needs no script. It sits below its trigger, or above when the viewport
 * has no room below.
 */
export function Popover({ id, label, class: classes, trigger, wide, children }: PopoverProps) {
	return (
		<>
			<PopoverButton id={id} label={label} class={classes} trigger={trigger} />
			<PopoverPanel id={id} wide={wide}>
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
	const name = identOf(id);
	return (
		<button
			type="button"
			popovertarget={name}
			aria-label={label}
			class={cn('cursor-pointer rounded-sm', classes)}
			style={{ 'anchor-name': `--${name}` }}
		>
			{trigger}
		</button>
	);
}

interface PanelProps {
	readonly id: string;
	readonly wide?: true | undefined;
	readonly children: JSX.Element;
}

/**
 * The panel of a popover. Inside a `<summary>`, a click on the panel would fold its section. A
 * trigger there therefore needs its panel outside the summary.
 */
export function PopoverPanel({ id, wide, children }: PanelProps) {
	const name = identOf(id);
	return (
		<div
			id={name}
			popover="auto"
			class={cn(
				'my-1 flex-col overflow-auto overscroll-contain rounded-lg border bg-popover p-3 text-left text-sm font-normal whitespace-normal text-foreground shadow-lg shadow-black/5 open:flex dark:shadow-black/40',
				wide === true
					? 'inset-x-0 inset-y-auto mx-4 w-auto justify-self-stretch [position-area:bottom_span-all] [position-try-fallbacks:flip-block]'
					: 'inset-auto mx-1 w-max [position-area:bottom_span-right] [position-try-fallbacks:flip-block,flip-inline,flip-block_flip-inline,--popover-across,--popover-centered]',
			)}
			style={{ 'position-anchor': `--${name}` }}
		>
			{children}
		</div>
	);
}

/**
 * An ID as a CSS identifier, which `anchor-name` needs. Each character outside letters, digits, and
 * `-` becomes its UTF-8 bytes in hex between underscores, so that two IDs never share one.
 */
function identOf(id: string) {
	return id.replaceAll(/[^\w\-]|_/gv, character => {
		const bytes = Array.from(UTF8.encode(character), byte => byte.toString(16));
		return `_${bytes.join('_')}_`;
	});
}

const UTF8 = new TextEncoder();
