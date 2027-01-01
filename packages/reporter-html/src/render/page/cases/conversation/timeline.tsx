import { conditionLabel, type Condition, type RunRecord } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { DecisionBadge, Votes } from '@ascendo/ui/grader.tsx';
import { PopoverButton, POPOVER_HEADING } from '@ascendo/ui/popover.tsx';
import { TONE_INFO, TONE_NEUTRAL, TONE_NEGATIVE } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { AttemptBadges, RunCell } from '#render/page/cases/marks.tsx';
import { TABLE_SUBGRID } from '#render/page/ui/marks.ts';
import { Prose } from '#render/page/ui/prose.tsx';

import { MARK_LABEL, timelineMark, type TimelineMark } from './marks.ts';
import type { CaseCells, Reason, Step } from './steps.ts';

interface Lane extends CaseCells {
	readonly condition: Condition;
	readonly runs: readonly RunRecord[];
	readonly steps: readonly Step[];
}

interface TimelineProps {
	readonly id: string;
	/** The Cases whose messages each Run sends first. */
	readonly before: readonly string[];
	readonly lanes: readonly Lane[];
}

/**
 * One line for each Attempt. It runs down through the messages to the score of the Case. A line that
 * stops early shows where the Attempt ended.
 */
export function Timeline({ id, before, lanes }: TimelineProps) {
	const rows = before.map((owner, index) => ({ owner, index }));
	return (
		<table
			class={cn(
				TABLE_SUBGRID,
				'grid w-full min-w-max gap-x-3 text-xs whitespace-nowrap',
				lanes.length > 1
					? 'grid-cols-[minmax(max-content,1fr)_max-content_max-content]'
					: 'grid-cols-[minmax(max-content,1fr)_max-content]',
			)}
		>
			<caption class="sr-only">Conversation of {id}</caption>
			<thead>
				<tr class="*:pb-1.5">
					<th
						scope="col"
						class="text-left align-bottom font-medium text-muted-foreground"
					>
						Message
					</th>
					<For each={lanes}>
						{({ condition, runs }) => (
							<th scope="col" class="grid gap-2 text-center font-normal">
								<span class="font-semibold">{conditionLabel(condition)}</span>
								<span class={cn(TRACKS, 'text-muted-foreground tabular-nums')}>
									<For each={runs}>
										{({ attempt }) => (
											<span>
												<span class="sr-only">Attempt </span>
												{attempt}
											</span>
										)}
									</For>
								</span>
							</th>
						)}
					</For>
				</tr>
			</thead>
			<tbody class="*:border-t *:border-border/60 [&_td]:flex [&_td]:gap-3 [&_td]:text-left [&_td>*]:shrink-0 [&_td>div]:grow [&_th]:pt-1.5 [&_th]:text-left [&_th]:leading-4">
				<For each={rows}>
					{({ owner, index }) => (
						<tr>
							<th scope="row" class="font-normal text-muted-foreground">
								<code>{owner}</code>
							</th>
							<For each={lanes}>
								{({ steps }) => (
									<Show when={steps[index]} keyed>
										{step => (
											<td>
												<Stops step={step} isFirst={index === 0} />
												<Details step={step} />
											</td>
										)}
									</Show>
								)}
							</For>
						</tr>
					)}
				</For>
				<tr>
					<th scope="row" class="font-semibold">
						<code>{id}</code>
					</th>
					<For each={lanes}>
						{({ condition, cells }) => (
							<td aria-label={`${conditionLabel(condition)} Runs for ${id}`}>
								<span class={TRACKS}>
									<For each={cells}>
										{run => (
											<span>
												<Show when={run} keyed>
													{sent => (
														<>
															<span
																aria-hidden="true"
																class={cn(LINE, 'h-2.25')}
															/>
															<RunCell run={sent} />
														</>
													)}
												</Show>
											</span>
										)}
									</For>
								</span>
							</td>
						)}
					</For>
				</tr>
			</tbody>
		</table>
	);
}

function Stops({ step: { stops }, isFirst }: StopsProps) {
	return (
		<span class={cn(TRACKS, '[&>span>*]:shrink-0')}>
			<For each={stops}>
				{stop => (
					<span>
						<Show when={stop.mark} keyed>
							{mark => {
								const label = MARK_LABEL[mark];
								return (
									<>
										<span
											aria-hidden="true"
											class={cn('h-1.75', { [LINE]: !isFirst })}
										/>
										<span
											class="flex"
											title={`Attempt ${stop.attempt}: ${label}`}
										>
											<span
												aria-hidden="true"
												class={timelineMark.icon({
													mark,
													class: 'size-3.5',
												})}
											/>
											<span class="sr-only">
												Attempt {stop.attempt}: {label}.{' '}
											</span>
										</span>
										<Show when={continues(mark)}>
											<span aria-hidden="true" class={cn(LINE, 'flex-1')} />
										</Show>
									</>
								);
							}}
						</Show>
					</span>
				)}
			</For>
		</span>
	);
}
function continues(mark: TimelineMark) {
	switch (mark) {
		case 'answered':
		case 'passed':
			return true;
		case 'failed':
		case 'errored':
		case 'unavailable':
		case 'interrupted':
			return false;
	}
}

function Details({ step: { checks, triggers, errors } }: { step: Step }) {
	return (
		<div class="flex min-h-10 flex-col items-start gap-2 py-2">
			<For each={checks}>
				{({ id, failures, unavailable }) => (
					<>
						<Show when={failures.length === 0 && unavailable.length === 0}>
							<div class="flex items-center gap-2">
								<DecisionBadge decision="passed" />
								<code>{id}</code>
							</div>
						</Show>
						<Reasons id={id} reasons={failures} status="failed" />
						<Reasons id={id} reasons={unavailable} status="unavailable" />
					</>
				)}
			</For>
			<Reasons reasons={errors} status="errored" />
			<For each={triggers}>
				{({ name, kind, fired, runs }) => (
					<Badge class={cn(TONE_INFO, PILL)} title="Fired" icon={triggerIcon({ kind })}>
						<span class="sr-only">Fired </span>
						<code>{name}</code>
						<Show when={fired < runs}>
							<span title={`Fired in ${fired} of ${runs} Attempts`}>
								{fired}/{runs}
							</span>
						</Show>
					</Badge>
				)}
			</For>
		</div>
	);
}

function Reasons({
	reasons,
	id,
	status,
}: {
	reasons: readonly Reason[];
	id?: string;
	status: 'failed' | 'unavailable' | 'errored';
}) {
	if (reasons.length === 0) return null;

	const common = reasons.length === 1 ? reasons[0] : null;
	return (
		<section class="w-full rounded-md border *:px-2.5">
			<h4
				class={cn(
					POPOVER_HEADING,
					'flex items-center gap-2 text-nowrap *:shrink-0 [&>code]:grow rounded-t-md border-none text-xs',
				)}
			>
				{status === 'errored' ? (
					<Badge class={TONE_NEGATIVE}>Session Errored</Badge>
				) : (
					<DecisionBadge decision={status} />
				)}
				<Show when={id}>
					<code>{id}</code>
				</Show>
				<Show when={common} keyed>
					{({ attempts }) => <AttemptBadges attempts={attempts} tone={TONE_NEUTRAL} />}
				</Show>
			</h4>
			<ul class="divide-y *:flex *:items-baseline *:gap-3 *:py-2 [&>li>span]:shrink-0">
				<For each={reasons}>
					{({ attempts, text }) => {
						if (common !== null && text === '') return null;

						let content: JSX.Element;
						if (typeof text === 'string') {
							content = (
								<p class="max-w-lg whitespace-pre-line text-pretty wrap-anywhere text-muted-foreground">
									<Prose text={text} />
								</p>
							);
						} else if ('votes' in text) {
							content = <Votes votes={text.votes} />;
						} else {
							content = (
								<PopoverButton
									id={`prerequisite-${text.id}`}
									class="underline underline-offset-2"
									label={`View Blocking Grader Evidence for ${text.case}`}
									trigger="View Evidence"
								/>
							);
						}
						return (
							<li>
								<Show when={common === null}>
									<AttemptBadges attempts={attempts} tone={TONE_NEUTRAL} />
								</Show>
								{content}
							</li>
						);
					}}
				</For>
			</ul>
		</section>
	);
}

const triggerIcon = tv({
	variants: {
		kind: {
			skill: 'icon-[lucide--zap]',
			agent: 'icon-[lucide--bot]',
			file: 'icon-[lucide--file-text]',
		},
	},
});

interface StopsProps {
	readonly step: Step;
	readonly isFirst: boolean;
}

const TRACKS = 'flex *:flex *:w-5 *:shrink-0 *:flex-col *:items-center';
const LINE = 'border-l border-muted-foreground/50';
const PILL = 'leading-tight *:shrink-0';
