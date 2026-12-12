import { formatDollarChange, formatDollars, formatRate } from '@ascendo/format';
import { axisOf } from '@ascendo/ui/axis.ts';
import { Change, changeText, DOT, Shift } from '@ascendo/ui/charts.tsx';
import { IntervalAxis, IntervalPlot } from '@ascendo/ui/interval.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { RoleReliability } from '@ascendo/ui/role-reliability.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, SCORE_SCALE, scoreFill } from '@ascendo/ui/score.tsx';
import { ShiftPlot } from '@ascendo/ui/shift-plot.tsx';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { cn } from 'tailwind-variants';

import { CASES, RELIABILITY, VERDICTS } from './sample-suite.ts';

const DOMAIN = { extent: 0.5 };
const K = axisOf({ min: 1, max: 10, count: 9, format: String });

type Verdict = (typeof VERDICTS)[number];

/** Both roles render on the server. The radio group selects one set of results without a script. */
export function ReportSpecimen() {
	return (
		<div class="group/report tabular-nums">
			<div class="flex flex-wrap items-center justify-between gap-2 border-b px-3 py-1.5">
				<fieldset class="flex gap-0.5 rounded-md border bg-muted/60 p-0.5 text-xs">
					<legend class="sr-only">Show results by role</legend>
					{VERDICTS.map(({ role, cases }) => (
						<label class="flex cursor-pointer items-center gap-1.5 rounded-sm px-2 py-1 font-medium text-muted-foreground has-checked:bg-card has-checked:text-foreground has-checked:shadow-sm has-checked:ring-1 has-checked:ring-border has-focus-visible:outline-2 has-focus-visible:outline-info">
							<input
								type="radio"
								name="report-role"
								value={role}
								checked={role === 'target'}
								class="sr-only"
							/>
							<RoleLabel role={role}>
								{role === 'target' ? 'Targets' : 'Canaries'}
							</RoleLabel>
							<span class="text-xs text-muted-foreground">{cases}</span>
						</label>
					))}
				</fieldset>
				<span class="hidden text-xs sm:inline-flex">
					<Pill kind="Harness" tone="neutral">
						<code class="font-semibold">claude</code>
					</Pill>
				</span>
			</div>
			{VERDICTS.map(result => (
				<div
					class={cn({
						'group-has-[[value=canary]:checked]/report:hidden':
							result.role === 'target',
						'hidden group-has-[[value=canary]:checked]/report:block':
							result.role === 'canary',
					})}
				>
					<RoleResults result={result} />
				</div>
			))}
		</div>
	);
}

function RoleResults({ result }: { result: Verdict }) {
	const { role, from, to, floor, interval, estimate, verdict } = result;
	const { mark, fill } = VERDICT_TONE[verdict];
	const shifts = CASES.filter(item => item.role === role).map(({ id, baseline, plugin }) => ({
		id,
		baseline: conditionOf(baseline),
		plugin: conditionOf(plugin),
	}));
	return (
		<>
			<div class="grid grid-cols-1 lg:grid-cols-[2fr_3fr]">
				<div class="flex min-w-0 flex-col justify-center gap-3 border-b p-3 sm:px-5 lg:border-r lg:border-b-0">
					<div class="flex items-center justify-between gap-2">
						<h2 class="text-sm font-medium">Mean Score</h2>
						<span class={mark}>{verdict}</span>
					</div>
					<div class="flex items-center justify-between gap-2">
						<div>
							<div class="flex items-center gap-1.5 text-xs text-muted-foreground">
								<span class={DOT.reference} />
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
								<span class={DOT.subject} />
								Plugin
							</div>
							<strong class="text-3xl font-semibold tracking-tight">
								{formatRate(to)}
							</strong>
						</div>
					</div>
					<div class="space-y-1">
						<IntervalAxis domain={DOMAIN} />
						<IntervalPlot
							domain={DOMAIN}
							floor={floor}
							interval={interval}
							estimate={estimate}
							fill={fill}
							confidence={0.95}
						/>
					</div>
					<p class="text-xs leading-5 text-muted-foreground">
						{role === 'target'
							? 'The plugin raised the mean score by 19.7 points. The entire 95% confidence interval sits above zero.'
							: 'The mean score fell by 0.6 points. The 95% confidence interval rules out a drop of 10 points or more.'}
					</p>
				</div>
				<div class="min-w-0 self-center px-3 py-2">
					<table class="w-full text-left text-xs max-sm:block">
						<thead class="text-xs text-muted-foreground max-sm:block">
							<tr class="*:pb-1 *:font-medium max-sm:flex max-sm:justify-between">
								<th>Case</th>
								<th class="hidden sm:table-cell">Baseline</th>
								<th class="hidden sm:table-cell">Plugin</th>
								<th class="text-right">Score Change</th>
								<th class="hidden text-right sm:table-cell">Cost Change</th>
							</tr>
						</thead>
						<tbody class="max-sm:block">
							{shifts.map(({ id, baseline, plugin }) => (
								<tr class="border-t hover:bg-muted/40 max-sm:grid max-sm:grid-cols-[1fr_auto] max-sm:gap-y-0.5 max-sm:py-1">
									<th scope="row" class="font-normal sm:py-1">
										<Popover
											id={`specimen-${id}`}
											label={`Show scores and cost for ${id}`}
											class="inline-flex min-h-6 items-center font-mono underline decoration-muted-foreground decoration-dotted underline-offset-4 hover:text-info"
											trigger={id}
										>
											<p class="mb-2 font-mono">{id}</p>
											<Shift from={baseline.score} to={plugin.score} />
											<p class="mt-2 text-muted-foreground">
												Mean cost per attempt went from{' '}
												{formatDollars(baseline.cost)} to{' '}
												{formatDollars(plugin.cost)}.
											</p>
											<p>
												Passes went from {baseline.passes} to{' '}
												{plugin.passes} out of {plugin.scores.length}.
											</p>
										</Popover>
									</th>
									<td class="max-sm:col-span-full sm:pr-3">
										<RunStrip condition="Baseline" scores={baseline.scores} />
									</td>
									<td class="max-sm:col-span-full sm:pr-3">
										<RunStrip condition="Plugin" scores={plugin.scores} />
									</td>
									<td class="text-right max-sm:col-start-2 max-sm:row-start-1">
										<Change delta={plugin.score - baseline.score} />
									</td>
									<td class="hidden text-right sm:table-cell">
										<span class={changeText(baseline.cost - plugin.cost)}>
											{formatDollarChange(plugin.cost - baseline.cost)}
										</span>
									</td>
								</tr>
							))}
						</tbody>
					</table>
					<div class="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground">
						<span>Score per Run</span>
						{SCORE_SCALE.map(({ fill, label }) => (
							<span class="flex items-center gap-1.5">
								<Cell fill={fill} />
								{label}
							</span>
						))}
					</div>
				</div>
			</div>
			<div class="border-t px-3 py-3">
				<div class="grid grid-cols-1 gap-5 md:grid-cols-2 md:max-lg:[&>figure:last-child]:col-span-2 lg:grid-cols-3">
					<RoleReliability curves={RELIABILITY[role]} x={K} />
					<ShiftPlot shifts={shifts} />
				</div>
				<p class="mt-2 text-center text-xs text-balance text-muted-foreground">
					{role === 'target'
						? 'With the plugin, all eight targets passed at least once in ten attempts. None passed all ten.'
						: 'With the plugin, every canary passed at least once in ten attempts. Seven passed all ten.'}
				</p>
			</div>
		</>
	);
}

function conditionOf({ scores, cost }: { scores: readonly number[]; cost: number }) {
	const { length: passes } = scores.filter(score => score === 1);
	return {
		scores,
		cost,
		score: scores.reduce((sum, score) => sum + score, 0) / scores.length,
		passes,
	};
}

function RunStrip({ condition, scores }: { condition: string; scores: readonly number[] }) {
	return (
		<span class="flex items-center gap-px">
			<span class="w-14 text-xs text-muted-foreground sm:hidden">{condition}</span>
			{scores.map((score, index) => (
				<Cell
					fill={scoreFill(score)}
					title={`${condition} ${index + 1} scored ${formatRate(score)}.`}
				/>
			))}
		</span>
	);
}
