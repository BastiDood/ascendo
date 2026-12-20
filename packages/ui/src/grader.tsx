import { For, Show } from 'solid-js';

import { TONE_POSITIVE, TONE_NEGATIVE } from './tone.ts';

interface Vote {
	readonly verdict: 'PASS' | 'FAIL';
	readonly rationale: string;
}

/** The votes of a judge, one row each. */
export function Votes({ votes }: { votes: readonly Vote[] }) {
	const showRationale = votes.some(({ rationale }) => rationale.trim() !== '');
	return (
		<table class="max-w-lg text-sm">
			<thead class="text-left text-xs whitespace-nowrap">
				<tr class="h-8 border-b">
					<th class="pr-4 text-right font-semibold">Vote</th>
					<th class="pr-4 font-semibold">Verdict</th>
					<Show when={showRationale}>
						<th class="font-semibold">Rationale</th>
					</Show>
				</tr>
			</thead>
			<tbody class="divide-y divide-border">
				<For each={votes}>
					{({ verdict, rationale }, index) => (
						<tr class="align-baseline">
							<td class="py-2 pr-4 text-right">{index() + 1}</td>
							<td class="py-2 pr-4">
								<span class={verdict === 'PASS' ? TONE_POSITIVE : TONE_NEGATIVE}>
									{verdict}
								</span>
							</td>
							<Show when={showRationale}>
								<td class="py-2 whitespace-pre-line wrap-anywhere">{rationale}</td>
							</Show>
						</tr>
					)}
				</For>
			</tbody>
		</table>
	);
}
