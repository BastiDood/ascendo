import { formatRate } from '@ascendo/format';
import type { Finding, GraderOutcome, RunRecord } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Votes } from '@ascendo/ui/grader.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { UNAVAILABLE_MARK } from '@ascendo/ui/score.tsx';
import { TONE_NEGATIVE, TONE_NEUTRAL, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { ELEVATED_BADGE, PILL_BUTTON } from '#render/page/ui/marks.ts';

import { attemptDetails, evidenceGroups } from './evidence-groups.ts';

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
									'flex flex-wrap items-center justify-between gap-x-6 gap-y-1',
								)}
							>
								<span>{kind}</span>
								<Show when={common} keyed>
									{({ attempts }) => (
										<AttemptBadges attempts={attempts} tone={tone} />
									)}
								</Show>
							</div>
							<ul class="max-w-lg divide-y text-xs">
								<For each={details}>
									{({ attempts, status, grade }) => (
										<li class="flex flex-wrap items-baseline gap-x-3 gap-y-1 py-2 first:pt-0 last:pb-0">
											<Show when={details.length > 1}>
												<AttemptBadges attempts={attempts} tone={tone} />
											</Show>
											<div class="min-w-0 text-muted-foreground whitespace-pre-line wrap-anywhere">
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

function AttemptBadges({ attempts, tone }: { attempts: readonly number[]; tone: string }) {
	return (
		<span class="flex flex-wrap gap-1 tabular-nums">
			<For each={attempts}>
				{attempt => (
					<Badge class={tone} title={`Plugin Attempt #${attempt}`}>
						#{attempt}
					</Badge>
				)}
			</For>
		</span>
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
			<Show when={grade} keyed fallback="No grade recorded.">
				{outcome => {
					switch (outcome.kind) {
						case 'judge':
							return <Votes votes={outcome.votes} />;
						case 'check': {
							const rationale = outcome.rationale ?? '';
							const fallback =
								outcome.value === null ? 'No explanation recorded.' : null;
							return (
								<>
									<Show
										when={
											typeof outcome.value === 'number' ||
											(outcome.value !== null && rationale === '')
										}
									>
										<span class="mr-1 font-medium text-foreground">
											{formatRate(outcome.score)}
										</span>
									</Show>
									{outcome.rationale ?? fallback}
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
				badge: cn(TONE_NEUTRAL, 'bg-muted text-muted-foreground'),
				icon: UNAVAILABLE_MARK,
			},
			Incomplete: { badge: ELEVATED_BADGE, icon: 'icon-[lucide--circle-pause]' },
		},
	},
});
