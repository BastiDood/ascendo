import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

interface TabButtonProps {
	readonly name: string;
	readonly value: string;
	readonly checked: boolean;
	readonly class: string;
	readonly 'aria-describedby'?: string;
	readonly onChange?: () => void;
	readonly children: JSX.Element;
}

export function TabButton(props: TabButtonProps) {
	return (
		<label
			class={cn(
				'cursor-pointer text-muted-foreground motion-safe:transition-colors hover:bg-info/10 hover:text-info has-checked:text-foreground has-checked:hover:text-info has-focus-visible:outline-2 has-focus-visible:outline-info',
				props.class,
			)}
		>
			<input
				class="sr-only"
				type="radio"
				name={props.name}
				value={props.value}
				checked={props.checked}
				aria-describedby={props['aria-describedby']}
				onChange={props.onChange}
			/>
			{props.children}
		</label>
	);
}
