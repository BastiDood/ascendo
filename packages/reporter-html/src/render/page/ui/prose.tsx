import { For, Show } from 'solid-js';

/** Text that marks code with backticks, such as a rationale. */
export function Prose({ text }: { text: string }) {
	const parts = text.split('`').map((part, index) => ({ part, isCode: index % 2 === 1 }));
	return (
		<For each={parts}>
			{({ part, isCode }) => (
				<Show when={isCode} fallback={part}>
					<code class="leading-none text-foreground">{part}</code>
				</Show>
			)}
		</For>
	);
}
