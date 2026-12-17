import { cn } from 'tailwind-variants';

import { TONE_POSITIVE, TONE_NEGATIVE } from './tone.ts';

interface Vote {
	readonly verdict: 'PASS' | 'FAIL';
	readonly rationale: string;
}

/** The votes of a judge, one row each. */
export function Votes({ votes }: { votes: readonly Vote[] }) {
	const showRationale = votes.some(({ rationale }) => rationale.trim() !== '');
	return (
		<table class={cn('max-w-full text-sm', { 'w-lg': showRationale })}>
			<thead class="text-left text-xs whitespace-nowrap text-muted-foreground">
				<tr class="h-8 border-b">
					<th class="pr-4 text-right font-medium">Vote</th>
					<th class="pr-4 font-medium">Verdict</th>
					{showRationale ? <th class="font-medium">Rationale</th> : null}
				</tr>
			</thead>
			<tbody class="divide-y divide-border">
				{votes.map(({ verdict, rationale }, index) => (
					<tr class="align-baseline">
						<td class="py-2 pr-4 text-right">{index + 1}</td>
						<td class="py-2 pr-4">
							<span
								class={cn({
									[TONE_POSITIVE]: verdict === 'PASS',
									[TONE_NEGATIVE]: verdict === 'FAIL',
								})}
							>
								{verdict}
							</span>
						</td>
						{showRationale ? (
							<td class="w-full py-2 whitespace-pre-line wrap-anywhere">
								{rationale}
							</td>
						) : null}
					</tr>
				))}
			</tbody>
		</table>
	);
}
