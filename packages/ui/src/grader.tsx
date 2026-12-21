import { For } from 'solid-js';
import { cn } from 'tailwind-variants';

import { scoreFill } from './score.tsx';

interface Vote {
	readonly verdict: 'PASS' | 'FAIL';
	readonly rationale: string;
}

/** Preserve the Judge's Vote order. Each dot represents one Vote. */
export function Votes({ votes }: { votes: readonly Vote[] }) {
	return (
		<ul class="max-w-lg space-y-1.5 text-sm">
			<For each={votes}>
				{({ verdict, rationale }) => (
					<li>
						<Rationale result={verdict} text={rationale} />
					</li>
				)}
			</For>
		</ul>
	);
}

export function Rationale({
	result,
	text,
}: {
	result: Vote['verdict'] | 'ERROR';
	text: string | undefined;
}) {
	let label: string;
	switch (result) {
		case 'PASS':
			label = 'Pass';
			break;
		case 'FAIL':
			label = 'Fail';
			break;
		case 'ERROR':
			label = 'Error';
	}
	return <ScoreRationale score={result === 'PASS' ? 1 : 0} label={label} text={text} />;
}

export function ScoreRationale({
	score,
	label,
	text,
}: {
	score: number;
	label: string;
	text: string | undefined;
}) {
	return (
		<p class="flex items-start gap-1.5">
			<span aria-hidden="true" class="flex h-lh shrink-0 items-center" title={label}>
				<span class={cn('size-2.5 rounded-full', scoreFill(score))} />
			</span>
			<span class="min-w-0 whitespace-pre-line wrap-anywhere text-muted-foreground">
				<span class="sr-only">{label} </span>
				{text}
			</span>
		</p>
	);
}
