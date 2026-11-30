import type { JSX } from '@solidjs/web';

interface PopoverProps {
	/** Unique on the page; it also names the anchor of the trigger. */
	readonly id: string;
	readonly label: string;
	/** The classes of the trigger. */
	readonly class: string;
	readonly trigger: JSX.Element;
	/** Whether the panel spans the viewport below its trigger, as a wide table needs. */
	readonly wide?: boolean;
	readonly children: JSX.Element;
}

/**
 * A native popover. The browser opens it on a click of its trigger and closes it on a click outside
 * or on Escape, so it needs no script. It sits below its trigger, or above when the viewport has no
 * room below.
 */
export function Popover({ id, label, class: classes, trigger, wide, children }: PopoverProps) {
	const anchor = `--${id}`;
	return (
		<>
			<button
				type="button"
				popovertarget={id}
				aria-label={label}
				class={`cursor-pointer rounded-sm ${classes}`}
				style={{ 'anchor-name': anchor }}
			>
				{trigger}
			</button>
			<div
				id={id}
				popover="auto"
				class={`my-1 rounded-lg border bg-popover p-3 text-left text-sm font-normal text-foreground shadow-lg shadow-black/5 dark:shadow-black/40 ${wide === true ? 'mx-4' : 'mx-1 w-max'}`}
				style={
					wide === true
						? {
								inset: 'auto 0',
								'position-anchor': anchor,
								'position-area': 'bottom span-all',
								'position-try-fallbacks': 'flip-block',
							}
						: {
								inset: 'auto',
								'position-anchor': anchor,
								'position-area': 'bottom span-right',
								'position-try-fallbacks': 'flip-block, flip-inline',
							}
				}
			>
				{children}
			</div>
		</>
	);
}
