import { formatDollarChange, formatDollars, formatRate } from '@ascendo/format';
import { axisOf } from '@ascendo/ui/axis.ts';
import { Change, DOT_REFERENCE, DOT_SUBJECT, Shift } from '@ascendo/ui/charts.tsx';
import { IntervalAxis, IntervalPlot } from '@ascendo/ui/interval.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { RoleReliability } from '@ascendo/ui/role-reliability.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, SCORE_SCALE, scoreFill } from '@ascendo/ui/score.tsx';
import { ShiftPlots, MEASURES } from '@ascendo/ui/shift-plot.tsx';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { For } from 'solid-js';
import { tv } from 'tailwind-variants';

import {
	CASES,
	RELIABILITY,
	VERDICTS,
	type SampleCondition,
	type Verdict,
} from '#features/sample-suite.ts';
import { TabButton } from '#features/tab-button.tsx';

const DOMAIN = { extent: 0.75 };
const K = axisOf({ min: 1, max: 5, count: 4, format: String });

const results = tv({
	base: 'hidden',
	variants: {
		role: {
			target: 'group-has-[[value=target]:checked]/report:block',
			canary: 'group-has-[[value=canary]:checked]/report:block',
		},
	},
});

/** Both roles render on the server. The radio group selects one set of results without a script. */
export function ReportSpecimen() {
	return (
		<div class="@container/report group/report tabular-nums">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
				<fieldset class="flex gap-0.5 rounded-md border bg-muted/60 p-0.5 text-xs">
					<legend class="sr-only">Show Results by Role</legend>
					<For each={VERDICTS}>
						{({ role, cases }) => (
							<TabButton
								class="flex items-center gap-1.5 rounded-sm px-2 py-1 font-medium has-checked:bg-card has-checked:shadow-sm has-checked:ring-1 has-checked:ring-border"
								name="report-role"
								value={role}
								checked={role === 'target'}
							>
								<RoleLabel role={role}>
									{role === 'target' ? 'Targets' : 'Canaries'}
								</RoleLabel>
								<span class="text-xs text-muted-foreground">{cases}</span>
							</TabButton>
						)}
					</For>
				</fieldset>
				<span class="hidden text-xs @2xl/report:inline-flex">
					<Pill kind="Harness" tone="neutral">
						<code class="font-semibold">claude</code>
					</Pill>
				</span>
			</div>
			<For each={VERDICTS}>
				{({ role, from, to, floor, interval, estimate, verdict }) => (
					<div class={results({ role })}>
						<RoleResults
							role={role}
							from={from}
							to={to}
							floor={floor}
							interval={interval}
							estimate={estimate}
							verdict={verdict}
						/>
					</div>
				)}
			</For>
		</div>
	);
}

function RoleResults({
	role,
	from,
	to,
	floor,
	interval,
	estimate,
	verdict,
}: Pick<Verdict, 'role' | 'from' | 'to' | 'floor' | 'interval' | 'estimate' | 'verdict'>) {
	const { mark, fill } = VERDICT_TONE[verdict];
	let scoreNote: string;
	let reliabilityNote: string;
	if (role === 'target') {
		scoreNote =
			'The plugin raised the mean score by 25.6 points. The 95% confidence interval lies entirely above zero.';
		reliabilityNote =
			'With the plugin, seven of eight targets passed at least once in five attempts. One passed all five.';
	} else {
		scoreNote =
			'The mean score fell by 1.7 points. The 95% confidence interval rules out a drop of 10 points or more.';
		reliabilityNote =
			'With the plugin, every canary passed at least once in five attempts. Seven passed all five.';
	}

	const rows = CASES.filter(item => item.role === role).map(({ id, baseline, plugin }) => ({
		id,
		baseline: conditionOf(baseline),
		plugin: conditionOf(plugin),
	}));
	const views = MEASURES.map(measure => ({
		measure,
		shifts: rows.map(({ id, baseline, plugin }) => {
			const point = {
				id,
				baseline: { score: baseline.score, value: baseline[measure] },
				plugin: { score: plugin.score, value: plugin[measure] },
			};

			if (measure === 'Tokens') {
				Object.assign(point, {
					breakdown: CATEGORIES.map(({ key, label }) => ({
						label,
						change: plugin.tokens[key] - baseline.tokens[key],
					})),
				});
			}
			return point;
		}),
	}));
	return (
		<>
			<div class="grid grid-cols-1 @5xl/report:grid-cols-[minmax(0,1fr)_max-content]">
				<div class="flex min-w-0 flex-col justify-center gap-3 border-b p-3 @2xl/report:px-5 @5xl/report:border-r @5xl/report:border-b-0">
					<div class="flex items-center justify-between gap-2">
						<span class={mark}>{verdict}</span>
						<h2 class="text-sm font-medium">Mean Score</h2>
					</div>
					<div class="flex items-center justify-between gap-2">
						<div>
							<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
								<span class={DOT_REFERENCE} />
								Baseline
							</div>
							<strong class="text-3xl font-semibold tracking-tight text-muted-foreground">
								{formatRate(from)}
							</strong>
						</div>
						<span
							aria-hidden="true"
							class="mt-4 icon-[lucide--move-right] size-5 text-muted-foreground"
						/>
						<div>
							<div class="flex items-center gap-1.5 text-xs">
								<span class={DOT_SUBJECT} />
								Plugin
							</div>
							<strong class="text-3xl font-semibold tracking-tight">
								{formatRate(to)}
							</strong>
						</div>
					</div>
					<div class="min-w-64 space-y-1">
						<IntervalAxis domain={DOMAIN} />
						<IntervalPlot
							domain={DOMAIN}
							floor={floor}
							change={{ estimate, interval }}
							fill={fill}
							confidence={0.95}
						/>
					</div>
					<p class="text-xs leading-5 text-muted-foreground">{scoreNote}</p>
				</div>
				<div class="min-w-0 self-center overflow-x-auto px-3 py-2">
					<table class="text-left text-xs @max-2xl/report:block @2xl/report:whitespace-nowrap @2xl/report:[&_tr>:not(:first-child)]:pl-4">
						<thead class="text-xs text-muted-foreground @max-2xl/report:block">
							<tr class="*:pb-1 *:font-medium @max-2xl/report:flex @max-2xl/report:justify-between">
								<th>Case</th>
								<th class="hidden @2xl/report:table-cell">Baseline</th>
								<th class="hidden @2xl/report:table-cell">Plugin</th>
								<th class="text-right">Score Change</th>
								<th class="hidden text-right @2xl/report:table-cell">
									Cost Change
								</th>
							</tr>
						</thead>
						<tbody class="@max-2xl/report:block">
							<For each={rows}>
								{({ id, baseline, plugin }) => (
									<tr class="border-t hover:bg-muted/40 @max-2xl/report:grid @max-2xl/report:grid-cols-[1fr_auto] @max-2xl/report:gap-y-0.5 @max-2xl/report:py-1">
										<th scope="row" class="font-normal @2xl/report:py-1">
											<Popover
												id={`specimen-${id}`}
												label={`Show scores and cost for ${id}`}
												class="inline-flex min-h-6 items-center font-mono underline decoration-muted-foreground decoration-dotted underline-offset-4 hover:text-info"
												trigger={id}
											>
												<p class={POPOVER_TITLE}>
													<code>{id}</code>
												</p>
												<Shift from={baseline.score} to={plugin.score} />
												<p class="mt-2 text-muted-foreground">
													Mean cost per attempt went from{' '}
													{formatDollars(baseline.Cost)} to{' '}
													{formatDollars(plugin.Cost)}.
												</p>
												<p>
													Passes went from {baseline.passes} to{' '}
													{plugin.passes} out of {plugin.scores.length}.
												</p>
											</Popover>
										</th>
										<td class="@max-2xl/report:col-span-full">
											<RunStrip
												condition="Baseline"
												scores={baseline.scores}
											/>
										</td>
										<td class="@max-2xl/report:col-span-full">
											<RunStrip condition="Plugin" scores={plugin.scores} />
										</td>
										<td class="text-right @max-2xl/report:col-start-2 @max-2xl/report:row-start-1">
											<Change delta={plugin.score - baseline.score} />
										</td>
										<td class="hidden text-right @2xl/report:table-cell">
											<Change
												delta={plugin.Cost - baseline.Cost}
												format={formatDollarChange}
												lowerIsBetter
											/>
										</td>
									</tr>
								)}
							</For>
						</tbody>
					</table>
					<div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
						<span>Score per Run</span>
						<For each={SCORE_SCALE}>
							{({ fill, label }) => (
								<span class="flex items-center gap-1.5">
									<Cell fill={fill} />
									{label}
								</span>
							)}
						</For>
					</div>
				</div>
			</div>
			<div class="border-t px-3 py-3">
				<p class="mb-2 text-xs text-muted-foreground">
					Let{' '}
					<math>
						<mi>k</mi>
					</math>{' '}
					be the number of attempts per case.
				</p>
				<div class="grid grid-cols-1 gap-5 @3xl/report:grid-cols-2 @3xl/report:@max-5xl/report:*:last:col-span-2 @5xl/report:grid-cols-3">
					<RoleReliability curves={RELIABILITY[role]} x={K} />
					<ShiftPlots role={role} views={views} />
				</div>
				<p class="mt-2 text-center text-xs text-balance text-muted-foreground">
					{reliabilityNote}
				</p>
			</div>
		</>
	);
}

const CATEGORIES = [
	{ key: 'input', label: 'Input' },
	{ key: 'read', label: 'Cache Read' },
	{ key: 'write', label: 'Cache Write' },
	{ key: 'output', label: 'Output' },
] as const;

function conditionOf({ scores, tokens, duration, turns }: SampleCondition) {
	const { length: passes } = scores.filter(score => score === 1);
	// Illustrative dollars per million tokens for the sample Suite only.
	const dollars =
		(10 * tokens.input + tokens.read + 12.5 * tokens.write + 50 * tokens.output) / 1_000_000;
	return {
		scores,
		Cost: Math.round(dollars * 100) / 100,
		Duration: duration,
		Turns: turns,
		Tokens: tokens.input + tokens.read + tokens.write + tokens.output,
		tokens,
		score: scores.reduce<number>((sum, score) => sum + score, 0) / scores.length,
		passes,
	};
}

function RunStrip({ condition, scores }: { condition: string; scores: readonly number[] }) {
	return (
		<span class="flex items-center gap-px">
			<span class="w-14 text-xs text-muted-foreground @2xl/report:hidden">{condition}</span>
			<For each={scores}>
				{(score, index) => (
					<Cell
						fill={scoreFill(score)}
						title={`${condition} ${index() + 1} scored ${formatRate(score)}.`}
					/>
				)}
			</For>
		</span>
	);
}
