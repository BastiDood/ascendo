import { formatRate } from '@ascendo/format';
import { FACET_ROW, FacetCell } from '@ascendo/ui/facet.tsx';
import { Votes } from '@ascendo/ui/grader.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { Cell, scoreFill } from '@ascendo/ui/score.tsx';
import { TriggerButton, TriggerPanel } from '@ascendo/ui/trigger.tsx';
import { For, Show, untrack } from 'solid-js';
import { cn } from 'tailwind-variants';

/** The sample case. Its expected trigger is the skill of the plugin. */
const CASE = 'refunds/partial-order';
const TRIGGER = 'Skill(refunds:partial-refund)';

const REFUND = 'refund-issued';
const TONE = 'tone';

/** Why the `.ts` grader failed an attempt. */
const NO_CALL = 'No call to `refunds.issue` matched order `1042`.';
const FULL_REFUND =
	'`refunds.issue` refunded the full order total of 42.00 for order `1042`. The customer requested a partial refund.';

/**
 * Sample attempts of one case. Each has the score of a `.ts` grader with its rationale and the votes of
 * a judge. A strict majority of PASS votes passes the judge. Both graders weigh 1.
 */
const FACETS = [
	{
		condition: 'Baseline',
		attempts: [
			{ refund: { score: 0, rationale: NO_CALL }, votes: ['PASS', 'PASS', 'FAIL'] },
			{ refund: { score: 1 }, votes: ['PASS', 'FAIL', 'FAIL'] },
			{ refund: { score: 0, rationale: NO_CALL }, votes: ['FAIL', 'FAIL', 'PASS'] },
		],
	},
	{
		condition: 'Plugin',
		attempts: [
			{ refund: { score: 1 }, votes: ['PASS', 'PASS', 'PASS'], fired: true },
			{ refund: { score: 1 }, votes: ['PASS', 'PASS', 'FAIL'], fired: true },
			{
				refund: { score: 0, rationale: FULL_REFUND },
				votes: ['PASS', 'PASS', 'PASS'],
				fired: false,
			},
		],
	},
] as const;

/** Every attempt of the sample case, faceted by condition, as the report lists them. */
export function GradingSpecimen() {
	return (
		<div class="not-prose my-4 overflow-x-auto rounded-md border p-2">
			<table class="w-full text-[0.8125rem] whitespace-nowrap">
				<thead class="text-left text-xs text-muted-foreground">
					<tr class="h-7 border-b">
						<th class="pr-4 font-medium">Condition</th>
						<th class="pr-4 font-medium">Attempt</th>
						<th class="pr-4 text-right font-medium">Score</th>
						<th class="pr-4 font-mono font-normal">{REFUND}</th>
						<th class="pr-4 font-mono font-normal">{TONE}</th>
						<th class="font-medium">Triggers</th>
					</tr>
				</thead>
				<For each={FACETS}>
					{({ condition, attempts }) => (
						<tbody>
							<For each={attempts}>
								{(attempt, index) => {
									const id = `${CASE}-${condition}-${untrack(index) + 1}`;
									const { length: passes } = attempt.votes.filter(
										vote => vote === 'PASS',
									);
									const tone = passes * 2 > attempt.votes.length ? 1 : 0;
									const score = (attempt.refund.score + tone) / 2;
									const triggers =
										'fired' in attempt
											? {
													id: `attempt-triggers-${id}`,
													runs: 1,
													results: [
														{
															name: TRIGGER,
															fired: Number(attempt.fired),
														},
													],
												}
											: null;
									return (
										<tr class={FACET_ROW}>
											<Show when={index() === 0}>
												<FacetCell span={attempts.length}>
													{condition}
												</FacetCell>
											</Show>
											<td class="pr-4">
												<span class="flex items-center gap-2">
													<Cell fill={scoreFill(score)} />
													{index() + 1}
												</span>
											</td>
											<td class="pr-4 text-right">
												<span
													class={score === 1 ? 'text-gain' : 'text-loss'}
												>
													{formatRate(score)}
												</span>
											</td>
											<td class="pr-4">
												<GraderScore
													id={`${id}-${REFUND}`}
													grader={REFUND}
													score={attempt.refund.score}
													reason={
														'rationale' in attempt.refund
															? attempt.refund
															: null
													}
												/>
											</td>
											<td class="pr-4">
												<GraderScore
													id={`${id}-${TONE}`}
													grader={TONE}
													score={tone}
													reason={tone < 1 ? attempt : null}
												/>
											</td>
											<td>
												<Show when={triggers} keyed>
													{triggers => (
														<>
															<TriggerButton {...triggers} />
															<TriggerPanel {...triggers} />
														</>
													)}
												</Show>
											</td>
										</tr>
									);
								}}
							</For>
						</tbody>
					)}
				</For>
			</table>
		</div>
	);
}

interface GraderScoreProps {
	/** Unique on the page. */
	readonly id: string;
	readonly grader: string;
	readonly score: number;
	/** The rationale or the votes behind a score below 1. Null for full credit. */
	readonly reason:
		| { readonly rationale: string }
		| { readonly votes: readonly ('PASS' | 'FAIL')[] }
		| null;
}

/** A grader score with the dot of its color. It opens its reason when it has one. */
function GraderScore({ id, grader, score, reason }: GraderScoreProps) {
	const mark = (
		<span class="flex items-center gap-1.5">
			<span class={cn('size-2.5 rounded-full', scoreFill(score))} />
			{formatRate(score)}
		</span>
	);
	return (
		<Show when={reason} keyed fallback={mark}>
			{reason => (
				<Popover
					id={`grader-${id}`}
					label={`Open the rationale of ${grader}.`}
					class="underline decoration-muted-foreground decoration-dotted underline-offset-4"
					trigger={mark}
				>
					{'votes' in reason ? (
						<Votes
							votes={reason.votes.map(verdict => ({
								verdict,
								rationale: rationaleOf(verdict),
							}))}
						/>
					) : (
						<p class="max-w-lg whitespace-pre-line">{reason.rationale}</p>
					)}
				</Popover>
			)}
		</Show>
	);
}

/** What the judge wrote for each verdict of a vote. */
function rationaleOf(verdict: 'PASS' | 'FAIL') {
	switch (verdict) {
		case 'PASS':
			return 'The reply confirms the refund and names the amount.';
		case 'FAIL':
			return 'The reply blames the customer for the damaged item.';
	}
}
