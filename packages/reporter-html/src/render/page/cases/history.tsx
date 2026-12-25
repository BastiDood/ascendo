import {
	CONDITIONS,
	conditionLabel,
	triggerName,
	type Condition,
	type ReportedRecording,
	type RunRecord,
	type Trigger,
	type TurnCheck,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { TONE_INFO, TONE_NEGATIVE, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import type { CaseHistory } from './histories.ts';
import { RunCell } from './marks.tsx';

interface HistoryProps {
	readonly id: string;
	readonly history: CaseHistory;
	readonly runs: Readonly<Record<Condition, readonly RunRecord[]>>;
}

/** A small track of the Turns before the Case. Its popover gives the details of each Turn. */
export function HistoryButton({ id, history, runs }: HistoryProps) {
	const { steps, skipped } = history;
	const label = [`History of ${id}. Turns: ${steps.length}.`];
	for (const condition of skipped) label.push(`A Turn stopped the ${conditionLabel(condition)}.`);
	return (
		<Popover
			id={`history-${id}`}
			label={label.join(' ')}
			class="flex min-h-7 items-center rounded-md border px-1.5 hover:bg-muted"
			panelClass="max-w-[calc(100dvw-1.5rem)]"
			trigger={<Track history={history} conditions={CONDITIONS} />}
		>
			<Lanes id={id} history={history} runs={runs} />
		</Popover>
	);
}

/** One line for each Condition from the first Turn down to the Runs of the Case. */
function Lanes({ id, history, runs }: HistoryProps) {
	const {
		steps,
		skipped: [stopped = 'plugin'],
	} = history;
	const lanes = CONDITIONS.map(condition => ({
		condition,
		marks: laneOf(history, runs, condition),
	}));
	const [first] = steps;
	if (typeof first === 'undefined') return null;

	// Every Turn before a Case belongs to one Conversation. Wide rows name it once in the header.
	const prefix = first.turn.slice(0, first.turn.indexOf('/') + 1);
	return (
		<div class="group/lanes @container/history w-176 max-w-full text-xs">
			<fieldset
				aria-label="Condition"
				class="sticky top-0 z-2 mb-3 flex min-w-0 gap-0.5 rounded-md bg-muted p-0.5 @lg/history:hidden"
			>
				<For each={CONDITIONS}>
					{condition => (
						<label class="relative flex min-w-0 flex-1 cursor-pointer flex-col items-center gap-1 rounded-sm px-2 py-1.5 text-muted-foreground has-checked:bg-popover has-checked:font-semibold has-checked:text-foreground has-checked:shadow-sm has-focus-visible:ring-2">
							<input
								type="radio"
								name={`lanes:${id}`}
								value={condition}
								checked={condition === stopped}
								class="absolute inset-0 size-full cursor-pointer opacity-0"
							/>
							{conditionLabel(condition)}
							<Track history={history} conditions={[condition]} />
						</label>
					)}
				</For>
			</fieldset>
			<table class="block">
				<caption class="sr-only">History of {id}</caption>
				<thead class="block font-medium text-muted-foreground @max-lg/history:sr-only">
					<tr class={cn(ROW, 'pb-2')}>
						<th scope="col" class="text-left font-medium">
							<code>{prefix.slice(0, -1)}</code>
						</th>
						<For each={CONDITIONS}>
							{condition => (
								<th scope="col" class="text-left font-medium">
									{conditionLabel(condition)}
								</th>
							)}
						</For>
					</tr>
				</thead>
				<tbody class="block">
					<For each={steps}>
						{({ turn, recordings }, index) => (
							<tr class={cn(ROW, 'pb-4')}>
								<th scope="row" class={cn(NAME, 'font-normal')}>
									<code>{turn.slice(prefix.length)}</code>
								</th>
								<For each={lanes}>
									{({ condition, marks }) => (
										<Step
											condition={condition}
											mark={marks[index()]}
											// Without another mark, the line leads to the Runs.
											next={marks[index() + 1] ?? 'recorded'}
											first={index() === 0}
											name={turn}
										>
											<Show when={recordings[condition]} keyed>
												{recording => <Recorded recording={recording} />}
											</Show>
										</Step>
									)}
								</For>
							</tr>
						)}
					</For>
					<tr class={ROW}>
						<th scope="row" class={cn(NAME, 'font-semibold')}>
							<code>{id}</code>
						</th>
						<For each={lanes}>
							{({ condition, marks }) => (
								<Show
									when={runs[condition].length > 0}
									fallback={
										<Step condition={condition} mark={marks.at(-1)} name={id} />
									}
								>
									<Finish
										condition={condition}
										runs={runs[condition]}
										name={id}
									/>
								</Show>
							)}
						</For>
					</tr>
				</tbody>
			</table>
		</div>
	);
}

/** The marks of the Turns. The Case has a mark only when it has no Runs to show instead. */
function laneOf(history: CaseHistory, runs: HistoryProps['runs'], condition: Condition) {
	const marks = marksOf(history, condition);
	if (runs[condition].length === 0) {
		marks.push(history.skipped.has(condition) ? 'skipped' : 'unreached');
	}
	return marks;
}

/** One line for each Condition. It turns amber after the Turn that stopped the Condition. */
function Track({
	history,
	conditions,
}: {
	history: CaseHistory;
	conditions: readonly Condition[];
}) {
	return (
		<span aria-hidden="true" class="flex max-w-full flex-col gap-0.5">
			<For each={conditions}>
				{condition => (
					<span class="flex h-2 items-center">
						<For each={marksOf(history, condition)}>
							{(mark, index) => (
								<>
									<Show when={index() > 0}>
										<span class={cn('h-px w-1.5 min-w-px', lineColor(mark))} />
									</Show>
									<span class={cn('size-1.5 shrink-0', dotClass(mark))} />
								</>
							)}
						</For>
					</span>
				)}
			</For>
		</span>
	);
}

/** A failed check skips every Turn after it. A stop of the Invocation leaves the others unreached. */
function marksOf({ steps, skipped }: CaseHistory, condition: Condition) {
	const missing = skipped.has(condition) ? 'skipped' : 'unreached';
	return steps.map(({ recordings }) => {
		const recording = recordings[condition];
		return typeof recording === 'undefined' ? missing : markOf(recording);
	});
}

function markOf({ checks }: ReportedRecording) {
	if (checks.length === 0) return 'recorded';
	return checks.every(({ result }) => result === 'PASS') ? 'passed' : 'failed';
}

function dotClass(mark: Mark) {
	switch (mark) {
		case 'recorded':
			return 'rounded-full bg-muted-foreground';
		case 'passed':
			return 'rounded-full bg-gain';
		case 'failed':
			return 'icon-[lucide--x] scale-200 text-loss';
		case 'skipped':
			return 'rounded-full border border-caution';
		case 'unreached':
			return 'rounded-full border border-muted-foreground/50';
	}
}

/** One mark on the line of a Condition with its text. Each half of the line has the color of the mark that it leads to. */
function Step({ condition, mark, next, first = false, name, children }: StepProps) {
	if (typeof mark === 'undefined') throw new TypeError(`No mark of \`${name}\`.`);

	const { icon, color, label } = appearanceOf(mark);
	return (
		<td class={cn(CELL, selectedClass(condition))}>
			<Show when={!first}>
				<span aria-hidden="true" class={cn(LINE, 'top-0 h-2', lineColor(mark))} />
			</Show>
			<Show when={next} keyed>
				{next => (
					<span
						aria-hidden="true"
						class={cn(LINE, 'top-2 bottom-0 @lg/history:-bottom-4', lineColor(next))}
					/>
				)}
			</Show>
			<span
				class={cn('absolute top-px left-0.5 z-1 flex rounded-full bg-popover', color)}
				title={label}
			>
				<span aria-hidden="true" class={cn(icon, 'size-3.5')} />
				<span class="sr-only">{label}</span>
			</span>
			<code class={cn('font-semibold wrap-anywhere @lg/history:hidden', color)}>{name}</code>
			{children}
		</td>
	);
}

interface FinishProps {
	readonly condition: Condition;
	readonly runs: readonly RunRecord[];
	readonly name: string;
}

/** The line ends in the Runs of the Case. A narrow panel shows its name beside them. */
function Finish({ condition, runs, name }: FinishProps) {
	return (
		<td class={cn(CELL, selectedClass(condition))}>
			<span aria-hidden="true" class={cn(LINE, 'top-0 h-2', lineColor('recorded'))} />
			<span class="sr-only">Case Runs</span>
			<span class="relative -ml-5 flex items-center gap-2">
				<span class="flex shrink-0 items-center gap-0.5 @lg/history:min-h-4">
					<For each={runs}>{run => <RunCell run={run} />}</For>
				</span>
				<code class="font-semibold wrap-anywhere @lg/history:hidden">{name}</code>
			</span>
		</td>
	);
}

/** Hides the timeline of the Condition whose tab is off. */
function selectedClass(condition: Condition) {
	switch (condition) {
		case 'baseline':
			return '@max-lg/history:group-has-[input[value=plugin]:checked]/lanes:hidden';
		case 'plugin':
			return '@max-lg/history:group-has-[input[value=baseline]:checked]/lanes:hidden';
	}
}

function lineColor(mark: Mark) {
	switch (mark) {
		case 'skipped':
			return 'bg-caution/60';
		case 'unreached':
			return 'bg-border';
		case 'recorded':
		case 'passed':
		case 'failed':
			return 'bg-muted-foreground/60';
	}
}

/** The icon stands alone. Its label serves a hover and a screen reader. */
export function appearanceOf(mark: Mark) {
	switch (mark) {
		case 'recorded':
			return {
				icon: 'icon-[lucide--circle-dot]',
				color: 'text-foreground',
				label: 'Recorded without Checks',
			};
		case 'passed':
			return { icon: 'icon-[lucide--circle-check]', color: 'text-gain', label: 'Passed' };
		case 'failed':
			return { icon: 'icon-[lucide--circle-x]', color: 'text-loss', label: 'Failed' };
		case 'skipped':
			return { icon: 'icon-[lucide--skip-forward]', color: 'text-caution', label: 'Skipped' };
		case 'unreached':
			return {
				icon: 'icon-[lucide--circle-dashed]',
				color: 'text-muted-foreground',
				label: 'Not Reached',
			};
	}
}

/** A long name wraps within its lane. */
const PILL = 'max-w-full whitespace-normal';

/** The checks of the Recording and every Trigger that fired. No declaration is needed to see one here. */
function Recorded({ recording: { checks, triggers } }: { recording: ReportedRecording }) {
	return (
		<div class="flex flex-col items-start gap-1 wrap-anywhere @max-lg/history:not-empty:mt-1">
			<For each={checks}>{check => <Check check={check} />}</For>
			<For each={triggers}>
				{trigger => (
					<Badge
						class={cn(TONE_INFO, PILL)}
						title="Fired"
						icon={triggerIcon(trigger.kind)}
					>
						<span class="sr-only">Fired </span>
						<code>{triggerName(trigger)}</code>
					</Badge>
				)}
			</For>
		</div>
	);
}

/** The color and the mark on the line show a Pass or a Fail. Only the other results need a word. */
function Check({ check: { id, result, rationale, votes = [] } }: { check: TurnCheck }) {
	if (result === 'PASS') {
		return (
			<Badge class={cn(TONE_POSITIVE, PILL)}>
				<span class="sr-only">Passed </span>
				<code>{id}</code>
			</Badge>
		);
	}

	const reasons = votes
		.filter(({ verdict }) => verdict === 'FAIL')
		.map(({ rationale }) => rationale);
	if (typeof rationale === 'string') reasons.push(rationale);
	return (
		<>
			<Badge class={cn(TONE_NEGATIVE, PILL)}>
				<span class={result === 'FAIL' ? 'sr-only' : ''}>{failureText(result)} </span>
				<code>{id}</code>
			</Badge>
			<For each={reasons}>
				{reason => <p class="whitespace-pre-line text-loss/75">{reason}</p>}
			</For>
		</>
	);
}

function triggerIcon(kind: Trigger['kind']) {
	switch (kind) {
		case 'skill':
			return 'icon-[lucide--zap]';
		case 'agent':
			return 'icon-[lucide--bot]';
	}
}

function failureText(result: Exclude<TurnCheck['result'], 'PASS'>) {
	switch (result) {
		case 'FAIL':
			return 'Failed';
		case 'ERROR':
			return 'Errored';
		case 'UNAVAILABLE':
			return 'Unavailable';
	}
}

/** A narrow panel shows the timeline of one Condition. Its tabs select which one. */
const ROW =
	'relative @max-lg/history:block @lg/history:grid @lg/history:grid-cols-[minmax(6rem,10rem)_1fr_1fr]';

const NAME = 'pr-4 text-left wrap-anywhere @max-lg/history:sr-only';

const CELL = 'pl-6 @max-lg/history:block @lg/history:relative @lg/history:pr-4';

interface StepProps {
	readonly condition: Condition;
	readonly mark: Mark | undefined;
	/** Absent at the end of the line. */
	readonly next?: Mark;
	readonly first?: boolean;
	/** The Turn or the Case. A narrow panel shows it above the text in the color of its mark. */
	readonly name: string;
	readonly children?: JSX.Element;
}

const LINE = 'absolute left-0.5 ml-[0.40625rem] w-px';

type Mark = (typeof TURN_MARKS)[number];

/** The marks of a Turn in the order of the legend. */
export const TURN_MARKS = ['recorded', 'passed', 'failed', 'skipped', 'unreached'] as const;
