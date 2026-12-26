import { CONDITIONS, conditionLabel, type Condition, type RunRecord } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { TONE_INFO, TONE_NEGATIVE, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { RunCell } from '#render/page/cases/marks.tsx';

import { appearanceOf } from './marks.ts';
import { hasSent, stepOf, type Reason, type Step } from './steps.ts';
import { Track } from './track.tsx';

export interface ConversationProps {
	readonly id: string;
	/** The Cases whose messages each Run sends first. */
	readonly before: readonly string[];
	readonly runs: Readonly<Record<Condition, readonly RunRecord[]>>;
}

/**
 * One line for each Attempt. It runs down through the messages to the score of the Case. A line that
 * stops early shows where the Attempt ended.
 */
export function Timeline({ id, before, runs }: ConversationProps) {
	const lanes = CONDITIONS.filter(condition => runs[condition].length > 0).map(condition => ({
		condition,
		runs: runs[condition],
		steps: before.map((_, index) => stepOf(runs[condition], index)),
	}));
	const rows = before.map((owner, index) => ({ owner, index }));
	// The Plugin is the subject of the report.
	const initial = lanes.at(-1);
	return (
		<div class="group/lanes text-xs max-lg:w-[min(36rem,calc(100dvw-4rem))]">
			<Show when={lanes.length > 1}>
				<fieldset
					aria-label="Condition"
					class="sticky top-0 z-2 mb-3 flex min-w-0 gap-0.5 rounded-md bg-muted p-0.5 lg:hidden"
				>
					<For each={lanes}>
						{({ condition, steps }) => (
							<label class="relative flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 rounded-sm px-2 py-1.5 text-muted-foreground has-checked:bg-popover has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
								<input
									type="radio"
									name={`timeline:${id}`}
									value={condition}
									checked={condition === initial?.condition}
									class="absolute inset-0 size-full cursor-pointer opacity-0"
								/>
								{conditionLabel(condition)}
								<Track steps={steps} />
							</label>
						)}
					</For>
				</fieldset>
			</Show>
			<table class={TABLE}>
				<caption class="sr-only">Conversation of {id}</caption>
				<thead class={cn(GROUP, 'max-lg:static!')}>
					<tr class={GROUP}>
						<th scope="col" class="max-lg:hidden">
							<span class="sr-only">Message</span>
						</th>
						<For each={lanes}>
							{({ condition, runs }) => (
								<th
									scope="col"
									class={cn(
										selectedClass(condition),
										'pb-1.5 text-left font-normal',
									)}
								>
									<span class="mb-2 block font-semibold max-lg:sr-only">
										{conditionLabel(condition)}
									</span>
									<span class="flex text-muted-foreground tabular-nums">
										<For each={runs}>
											{({ attempt }) => (
												<span class={cn(TRACK, 'text-center')}>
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
				<tbody class={GROUP}>
					<For each={rows}>
						{({ owner, index }) => (
							<tr class={GROUP}>
								<th
									scope="row"
									class={cn(NAME, 'font-normal text-muted-foreground')}
								>
									<code>{owner}</code>
								</th>
								<For each={lanes}>
									{({ condition, runs, steps }) => (
										<Show when={steps[index]} keyed>
											{step => (
												<td class={cn(selectedClass(condition), LANE)}>
													<Stops
														step={step}
														isFirst={index === 0}
														continues={runs.map(run =>
															hasSent(run, index + 1),
														)}
													/>
													<Details step={step} name={owner} />
												</td>
											)}
										</Show>
									)}
								</For>
							</tr>
						)}
					</For>
					<tr class={GROUP}>
						<th scope="row" class={cn(NAME, 'font-semibold')}>
							<code>{id}</code>
						</th>
						<For each={lanes}>
							{({ condition, runs }) => (
								<td class={cn(selectedClass(condition), LANE)}>
									<span class="flex shrink-0">
										<For each={runs}>
											{run => (
												<span
													class={cn(
														TRACK,
														'relative flex h-4 justify-center',
													)}
												>
													<Show when={hasSent(run, before.length)}>
														<span
															aria-hidden="true"
															class={cn(LINE, 'top-0 h-2')}
														/>
														<span class="relative mt-1 h-fit">
															<RunCell run={run} />
														</span>
													</Show>
												</span>
											)}
										</For>
									</span>
									<code class="pl-3 font-semibold wrap-anywhere lg:hidden">
										{id}
									</code>
								</td>
							)}
						</For>
					</tr>
				</tbody>
			</table>
		</div>
	);
}

interface StopsProps {
	readonly step: Step;
	readonly isFirst: boolean;
	/** Whether each Attempt sent the next message. */
	readonly continues: readonly boolean[];
}

function Stops({ step: { stops }, isFirst, continues }: StopsProps) {
	const tracks = stops.map((stop, index) => ({ stop, isOpen: continues[index] === true }));
	return (
		<span class="flex shrink-0 self-stretch">
			<For each={tracks}>
				{({ stop, isOpen }) => (
					<span class={cn(TRACK, 'relative flex justify-center')}>
						<Show when={stop.mark} keyed>
							{mark => {
								const { icon, color, label } = appearanceOf(mark);
								return (
									<>
										<Show when={!isFirst}>
											<span
												aria-hidden="true"
												class={cn(LINE, 'top-0 h-2')}
											/>
										</Show>
										<Show when={isOpen}>
											<span
												aria-hidden="true"
												class={cn(LINE, 'top-2 bottom-0')}
											/>
										</Show>
										<span
											class={cn(
												'relative mt-px flex h-fit rounded-full bg-popover',
												color,
											)}
											title={`Attempt ${stop.attempt}: ${label}`}
										>
											<span aria-hidden="true" class={cn(icon, 'size-3.5')} />
											<span class="sr-only">
												Attempt {stop.attempt}: {label}.{' '}
											</span>
										</span>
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

/** What happened at one message. A narrow panel names the message here. */
function Details({ step: { checks, triggers, errors }, name }: { step: Step; name: string }) {
	return (
		<div class="flex min-w-0 flex-col max-w-72 lg:min-w-36 items-start gap-1.5 min-h-10 pb-6 pl-3 wrap-anywhere max-lg:max-w-none">
			<code class="text-muted-foreground lg:hidden">{name}</code>
			<For each={checks}>
				{({ id, failures }) => {
					let tone = TONE_POSITIVE;
					let label = 'Passed';
					if (failures.length > 0) {
						tone = TONE_NEGATIVE;
						label = 'Failed';
					}

					return (
						<>
							<Badge class={cn(tone, PILL)} title={label}>
								<span class="sr-only">{label} </span>
								<code>{id}</code>
							</Badge>
							<Reasons reasons={failures} />
						</>
					);
				}}
			</For>
			<Show when={errors.length > 0}>
				<Badge class={cn(TONE_NEGATIVE, PILL)}>Session Errored</Badge>
				<Reasons reasons={errors} />
			</Show>
			<For each={triggers}>
				{({ name, kind, fired, runs }) => (
					<Badge class={cn(TONE_INFO, PILL)} title="Fired" icon={triggerIcon(kind)}>
						<span class="sr-only">Fired </span>
						<code>{name}</code>
						<Show when={fired < runs}>
							<span class="shrink-0" title={`Fired in ${fired} of ${runs} Attempts`}>
								{fired}/{runs}
							</span>
						</Show>
					</Badge>
				)}
			</For>
		</div>
	);
}

function Reasons({ reasons }: { reasons: readonly Reason[] }) {
	return (
		<For each={reasons}>
			{({ attempts, text }) => (
				<p class="flex gap-1.5 leading-normal text-muted-foreground">
					<span class="shrink-0 text-loss tabular-nums">
						{attempts.map(attempt => `#${attempt}`).join(' ')}
					</span>
					<span class="min-w-0 whitespace-pre-line">
						<Prose text={text} />
					</span>
				</p>
			)}
		</For>
	);
}

/** A rationale marks code with backticks. */
function Prose({ text }: { text: string }) {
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

function triggerIcon(kind: Step['triggers'][number]['kind']) {
	switch (kind) {
		case 'skill':
			return 'icon-[lucide--zap]';
		case 'agent':
			return 'icon-[lucide--bot]';
	}
}

/** Hides the timeline of the Condition whose tab is off. */
function selectedClass(condition: Condition) {
	switch (condition) {
		case 'baseline':
			return 'max-lg:group-has-[input[value=plugin]:checked]/lanes:hidden';
		case 'plugin':
			return 'max-lg:group-has-[input[value=baseline]:checked]/lanes:hidden';
	}
}

/** The columns of every row stay aligned. A narrow panel shows the timeline of one Condition. */
const TABLE = 'block lg:grid lg:grid-cols-[fit-content(11rem)_auto_auto] lg:gap-x-8';
const GROUP = 'block lg:col-span-full lg:grid lg:grid-cols-subgrid';
const LANE = 'flex min-w-0 items-start';
const NAME = 'text-left leading-4 wrap-anywhere max-lg:sr-only';
/** The column of one Attempt. */
const TRACK = 'block w-5 shrink-0';
const LINE = 'absolute left-1/2 w-px -translate-x-1/2 bg-muted-foreground/50';
/** A long name wraps within its lane. */
const PILL = 'max-w-full leading-tight whitespace-normal';
