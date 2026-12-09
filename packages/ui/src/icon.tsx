interface IconProps {
	/** The icon class, such as `icon-[lucide--timer]`, written out so that Tailwind finds it. */
	readonly class: string;
	/** What the icon stands for. Screen readers read it. A hover shows it. */
	readonly label: string;
}

/** A Lucide icon that Tailwind draws as a mask in the current color. It has a label for screen readers. */
export function Icon({ class: icon, label }: IconProps) {
	return (
		<span class="inline-flex shrink-0" title={label}>
			<span aria-hidden="true" class={icon} />
			<span class="sr-only">{label}</span>
		</span>
	);
}
