import { formatRate } from '@ascendo/format';
import type { Finding, GraderOutcome, RunRecord } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Votes } from '@ascendo/ui/grader.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { UNAVAILABLE_MARK } from '@ascendo/ui/score.tsx';
import { TONE_CAUTION, TONE_NEGATIVE, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { PILL_BUTTON } from '#render/page/ui/marks.ts';

import { attemptDetails, evidenceGroups } from './evidence-groups.ts';
import { AttemptBadges } from './marks.tsx';

interface EvidenceProps {
	readonly id: string;
	readonly finding: Finding;
	readonly runs: readonly RunRecord[];
}

export function EvidencePills({ id, finding, runs }: EvidenceProps) {
	const { grader } = finding;
	return (
		<>
			<For each={evidenceGroups(finding, runs).toArray()}>
				{({ kind, attempts }) => {
					const details = attemptDetails(grader, attempts);
					const common = details.length === 1 ? details.at(0) : null;
					const { icon, badge } = evidenceStyle({ kind });
					const tone = badge();
					const label = `${attempts.length} ${kind} for ${grader}. View Plugin Attempts.`;
					return (
						<Popover
							id={`evidence-${kind}-${id}`}
							label={label}
							class={cn(PILL_BUTTON, 'min-h-7 w-7 justify-center')}
							trigger={
								<Badge
									class={cn(tone, 'h-5 min-w-6 justify-center')}
									title={label}
									icon={icon()}
								>
									{null}
								</Badge>
							}
						>
							<div
								class={cn(
									POPOVER_TITLE,
									'flex items-center gap-2 text-nowrap *:shrink-0',
								)}
							>
								<Show when={common} keyed>
									{({ attempts }) => (
										<AttemptBadges attempts={attempts} tone={tone} />
									)}
								</Show>
								<span>{kind}</span>
							</div>
							<ul class="max-w-lg divide-y text-xs *:flex *:items-baseline *:gap-3 *:py-2 *:first:pt-0 *:last:pb-0 [&_li>span]:shrink-0">
								<For each={details}>
									{({ attempts, status, grade }) => (
										<li>
											<Show when={details.length > 1}>
												<AttemptBadges attempts={attempts} tone={tone} />
											</Show>
											<div class="text-muted-foreground whitespace-pre-line text-pretty wrap-anywhere [&>span]:mr-1">
												<AttemptEvidence status={status} grade={grade} />
											</div>
										</li>
									)}
								</For>
							</ul>
						</Popover>
					);
				}}
			</For>
		</>
	);
}

function AttemptEvidence({
	status,
	grade,
}: {
	status: RunRecord['status'];
	grade: GraderOutcome | undefined;
}) {
	return (
		<Show when={status !== 'interrupted'} fallback="Interrupted">
			<Show when={status === 'errored'}>
				<p class="text-loss">Errored</p>
			</Show>
			<Show when={grade} keyed>
				{outcome => {
					switch (outcome.kind) {
						case 'judge':
							return <Votes votes={outcome.votes} />;
						case 'blocked':
							return outcome.rationale;
						case 'assertion':
						case 'metric': {
							const { rationale } = outcome;
							return (
								<>
									<Show
										when={
											typeof outcome.value === 'number' ||
											(outcome.value !== null && rationale === '')
										}
									>
										<span class="font-medium text-foreground">
											{formatRate(Number(outcome.value))}
										</span>
									</Show>
									{rationale}
								</>
							);
						}
					}
				}}
			</Show>
		</Show>
	);
}

const evidenceStyle = tv({
	slots: { badge: '', icon: '' },
	variants: {
		kind: {
			Pass: { badge: TONE_POSITIVE, icon: 'icon-[lucide--check]' },
			Fail: { badge: TONE_NEGATIVE, icon: 'icon-[lucide--x]' },
			Unavailable: {
				badge: TONE_CAUTION,
				icon: UNAVAILABLE_MARK,
			},
			Incomplete: { badge: TONE_CAUTION, icon: 'icon-[lucide--circle-pause]' },
		},
	},
});
