import { conditionLabel, type Condition, type RunRecord } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { TONE_INFO, TONE_NEGATIVE, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { RunCell } from '#render/page/cases/marks.tsx';
import { Prose } from '#render/page/ui/prose.tsx';

import { appearanceOf } from './marks.ts';
import { sentAt, type CaseCells, type Reason, type Step } from './steps.ts';
import { Track } from './track.tsx';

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
	// The Plugin is the subject of the report.
	const initial = lanes.at(-1);
	return (
		<div class="group/lanes text-xs">
			<Show when={lanes.length > 1}>
				<fieldset
					aria-label="Condition"
					class="sticky top-0 z-2 mb-3 flex min-w-0 gap-0.5 rounded-md bg-muted p-0.5 @4xl/cases:hidden"
				>
					<For each={lanes}>
						{({ condition, steps, preview }) => (
							<label class="relative flex min-w-0 flex-1 cursor-pointer items-center justify-center gap-2 @max-md/cases:flex-col @max-md/cases:gap-1 rounded-sm px-2 py-1.5 text-muted-foreground has-checked:bg-popover has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
								<input
									type="radio"
									name={`timeline:${id}`}
									value={condition}
									checked={condition === initial?.condition}
									class="absolute inset-0 size-full cursor-pointer opacity-0"
								/>
								{conditionLabel(condition)}
								<Track steps={steps} preview={preview} />
							</label>
						)}
					</For>
				</fieldset>
			</Show>
			<table
				class={cn(
					TABLE,
					lanes.length > 1
						? '@4xl/cases:grid-cols-[fit-content(20%)_auto_auto] @4xl/cases:has-[p]:grid-cols-[fit-content(20%)_1fr_1fr]'
						: '@4xl/cases:grid-cols-[fit-content(20%)_1fr]',
				)}
			>
				<caption class="sr-only">Conversation of {id}</caption>
				<thead class={cn(GROUP, '@max-4xl/cases:static!')}>
					<tr class={GROUP}>
						<th scope="col" class="@max-4xl/cases:hidden">
							<span class="sr-only">Message</span>
						</th>
						<For each={lanes}>
							{({ condition, runs }) => (
								<th
									scope="col"
									class={cn(
										selectedClass(condition),
										'pb-1.5 text-center font-normal',
									)}
								>
									<span class="mb-2 block font-semibold @max-4xl/cases:sr-only">
										{conditionLabel(condition)}
									</span>
									<span class="flex text-muted-foreground tabular-nums">
										<For each={runs}>
											{({ attempt }) => (
												<span class={TRACK}>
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
							<tr class={cn(GROUP, ROW)}>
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
														continues={runs.map(
															run =>
																typeof sentAt(run, index + 1) !==
																'undefined',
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
					<tr class={cn(GROUP, ROW)}>
						<th scope="row" class={cn(NAME, 'font-semibold')}>
							<code>{id}</code>
						</th>
						<For each={lanes}>
							{({ condition, cells }) => (
								<td class={cn(selectedClass(condition), LANE)}>
									<span class="flex shrink-0">
										<For each={cells}>
											{run => (
												<span class={TRACK}>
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
									<code class="pt-1.5 pl-3 leading-4 font-semibold wrap-anywhere @4xl/cases:hidden">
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
					<span class={TRACK}>
						<Show when={stop.mark} keyed>
							{mark => {
								const { icon, color, label } = appearanceOf(mark);
								return (
									<>
										<span
											aria-hidden="true"
											class={cn('h-1.75 shrink-0', { [LINE]: !isFirst })}
										/>
										<span
											class={cn('flex shrink-0', color)}
											title={`Attempt ${stop.attempt}: ${label}`}
										>
											<span
												aria-hidden="true"
												class={cn(icon, 'size-3.5 @max-md/cases:size-2.5')}
											/>
											<span class="sr-only">
												Attempt {stop.attempt}: {label}.{' '}
											</span>
										</span>
										<Show when={isOpen}>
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

/** What happened at one message. A narrow panel names the message here. */
function Details({ step: { checks, triggers, errors }, name }: { step: Step; name: string }) {
	return (
		<div class="flex min-h-10 min-w-0 flex-col items-start gap-1.5 pt-1.5 pb-4 pl-3 @max-md/cases:pl-2 wrap-anywhere">
			<code class="text-muted-foreground @4xl/cases:hidden">{name}</code>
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
				<p class="flex w-full flex-wrap gap-1.5 leading-normal text-muted-foreground">
					<span class="text-loss tabular-nums">
						{attempts.map(attempt => `#${attempt}`).join(' ')}
					</span>
					<span class="min-w-0 flex-[1_1_10rem] whitespace-pre-line text-pretty">
						<Prose text={text} />
					</span>
				</p>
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
		case 'file':
			return 'icon-[lucide--file-text]';
	}
}

/** Hides the timeline of the Condition whose tab is off. */
function selectedClass(condition: Condition) {
	switch (condition) {
		case 'baseline':
			return '@max-4xl/cases:group-has-[input[value=plugin]:checked]/lanes:hidden';
		case 'plugin':
			return '@max-4xl/cases:group-has-[input[value=baseline]:checked]/lanes:hidden';
	}
}

/** The columns of every row stay aligned. A narrow panel shows the timeline of one Condition. */
const TABLE = 'block w-full @4xl/cases:grid @4xl/cases:gap-x-3';
const GROUP = 'block @4xl/cases:col-span-full @4xl/cases:grid @4xl/cases:grid-cols-subgrid';
const LANE = 'flex min-w-0 items-start text-left';
/** Separates the messages, so that a name stays with its marks across both Conditions. */
const ROW = 'border-t border-border/60';
const NAME = 'min-w-0 pt-1.5 text-left leading-4 wrap-anywhere @max-4xl/cases:sr-only';
/** The column of one Attempt. */
const TRACK =
	'flex w-5 @max-5xl/cases:w-4 @max-md/cases:w-3 @max-md/cases:text-[0.625rem] shrink-0 flex-col items-center';
const LINE = 'border-l border-muted-foreground/50';
const PILL = 'max-w-full leading-tight whitespace-normal [&>[aria-hidden]]:shrink-0';
