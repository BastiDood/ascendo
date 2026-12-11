import { formatDollarChange, formatDollars, formatRate } from '@ascendo/format';
import { axisOf } from '@ascendo/ui/axis.ts';
import { changeBadge, DOT, Shift } from '@ascendo/ui/charts.tsx';
import { IntervalAxis, IntervalPlot } from '@ascendo/ui/interval.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { At, Lines, Panel, type Scales } from '@ascendo/ui/plot.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { Cell, scoreFill } from '@ascendo/ui/score.tsx';
import { ShiftPlot } from '@ascendo/ui/shift-plot.tsx';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';

import { ALL_PASS, CASES, VERDICTS } from './sample-suite.ts';

type Role = keyof typeof ALL_PASS;

/** The plot spans this window of changes. */
const DOMAIN = { extent: 0.5 };

/** A Verdict for each Role on one shared axis, as the report draws them. */
export function VerdictRows() {
	return (
		<table class="w-full text-sm whitespace-nowrap">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-9 align-bottom">
					<th class="pr-5 pb-2 font-medium">Role</th>
					<th class="pr-5 pb-2 text-right font-medium">Cases</th>
					<th class="pr-5 pb-2 font-medium">Mean Score</th>
					<th class="w-full px-10 pb-2 font-normal">
						<IntervalAxis domain={DOMAIN} />
					</th>
					<th class="pb-2 font-medium">Verdict</th>
				</tr>
			</thead>
			<tbody>
				{VERDICTS.map(({ role, cases, from, to, floor, interval, estimate, verdict }) => (
					<tr class="h-12 border-t">
						<td class="pr-5 font-medium">
							<RoleLabel role={role}>{titleOf(role)}</RoleLabel>
						</td>
						<td class="pr-5 text-right">{cases}</td>
						<td class="pr-5">
							<Shift from={from} to={to} />
						</td>
						<td class="px-10">
							<IntervalPlot
								domain={DOMAIN}
								floor={floor}
								interval={interval}
								estimate={estimate}
								fill={VERDICT_TONE[verdict].fill}
								confidence={0.95}
							/>
						</td>
						<td>
							<span class={VERDICT_TONE[verdict].mark}>{verdict}</span>
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** Each sample case with the mean score and the passes of each condition. */
const SHIFTS = CASES.map(({ id, role, baseline, plugin }) => ({
	id,
	role,
	baseline: conditionOf(baseline),
	plugin: conditionOf(plugin),
}));

function conditionOf({ scores, cost }: { scores: readonly number[]; cost: number }) {
	const { length: passes } = scores.filter(score => score === 1);
	return {
		scores,
		cost,
		score: scores.reduce((sum, score) => sum + score, 0) / scores.length,
		passes,
	};
}

/**
 * A role as the report lists it: how reliably it passes, how each case shifted in score and cost, and
 * then its cases. It folds without a script.
 */
export function RoleSection({ role, open }: { role: Role; open: boolean }) {
	const shifts = SHIFTS.filter(shift => shift.role === role);
	return (
		<details class="group border-t" open={open}>
			<summary class="flex h-11 cursor-pointer list-none items-center gap-2 px-5 text-sm font-medium hover:bg-muted/40">
				<span class="icon-[lucide--chevron-right] text-muted-foreground group-open:hidden" />
				<span class="hidden icon-[lucide--chevron-down] text-muted-foreground group-open:inline-block" />
				<RoleLabel role={role}>{titleOf(role)}</RoleLabel>
				<span class="badge tone-neutral">{shifts.length} Cases</span>
			</summary>
			<div class="grid grid-cols-1 border-t md:grid-cols-2 md:divide-x">
				<div class="min-w-0 px-5 py-4">
					<ReliabilitySpecimen role={role} />
				</div>
				<div class="min-w-0 border-t px-5 py-4 md:border-t-0">
					<ShiftPlot shifts={shifts} />
				</div>
			</div>
			<div class="overflow-x-auto border-t px-5 py-3">
				<CaseRows shifts={shifts} />
			</div>
		</details>
	);
}

/** Each case as the report lists it: its mean score, its cost, the cell of each attempt, and its passes. */
function CaseRows({ shifts }: { shifts: typeof SHIFTS }) {
	return (
		<table class="w-full text-sm whitespace-nowrap">
			<thead class="text-left text-xs text-muted-foreground">
				<tr>
					<th class="pr-5 pb-2 font-medium">Case</th>
					<th class="pr-5 pb-2 font-medium">Baseline → Plugin</th>
					<th class="pr-5 pb-2 font-medium">Cost</th>
					<th class="pr-5 pb-2 font-medium">Runs</th>
					<th class="pb-2 text-right font-medium">Passed</th>
				</tr>
			</thead>
			<tbody>
				{shifts.map(({ id, role, baseline, plugin }) => (
					<tr class="border-t">
						<th scope="row" aria-label={id} class="py-2 pr-5 text-left font-normal">
							<Popover
								id={`specimen-${id}`}
								label={`Explain the case ${id}.`}
								class="font-mono underline decoration-muted-foreground decoration-dotted underline-offset-4 hover:text-foreground"
								trigger={id}
							>
								<p class="max-w-64">
									A {role}. Its mean score went from {formatRate(baseline.score)}{' '}
									without the plugin to {formatRate(plugin.score)} with it.
								</p>
							</Popover>
						</th>
						<td class="py-2 pr-5">
							<Shift from={baseline.score} to={plugin.score} change />
						</td>
						<td class="py-2 pr-5">
							<span class="flex items-baseline gap-1.5">
								<span class="text-muted-foreground">
									{formatDollars(baseline.cost)} →
								</span>
								{formatDollars(plugin.cost)}
								<span class={changeBadge(baseline.cost - plugin.cost)}>
									{formatDollarChange(plugin.cost - baseline.cost)}
								</span>
							</span>
						</td>
						<td class="py-2 pr-5">
							<span class="flex flex-col gap-0.5">
								<RunStrip condition="Baseline" scores={baseline.scores} />
								<RunStrip condition="Plugin" scores={plugin.scores} />
							</span>
						</td>
						<td class="py-2 text-right">
							<span class="text-muted-foreground">
								{baseline.passes}/{baseline.scores.length} →
							</span>{' '}
							{plugin.passes}/{plugin.scores.length}
						</td>
					</tr>
				))}
			</tbody>
		</table>
	);
}

/** One cell for each attempt of a condition in the color of its score. */
function RunStrip({ condition, scores }: { condition: string; scores: readonly number[] }) {
	return (
		<span class="flex gap-0.5">
			{scores.map((score, index) => (
				<Cell
					fill={scoreFill(score)}
					title={`${condition} ${index + 1} scored ${formatRate(score)}.`}
				/>
			))}
		</span>
	);
}

/** The settings that every Run of a report shares. */
export function RunPills() {
	return (
		<div class="flex flex-wrap gap-2 text-sm">
			<Pill kind="Report" tone="neutral">
				<span class="font-mono font-semibold">7f3fb02</span>
			</Pill>
			<Pill kind="Harness" tone="neutral">
				<span class="font-mono font-semibold">claude</span>
			</Pill>
			<Pill kind="Pin" tone="neutral">
				<span class="font-mono font-semibold">29d3ceb</span>
			</Pill>
		</div>
	);
}

/** The axis of k up to the runs of each case, as the report draws it. */
const K = axisOf({ min: 1, max: 10, count: 9, format: String });
const RATE = axisOf({ min: 0, max: 1, count: 4, format: formatRate });

/** How often every one of k attempts passes, without and with the plugin. */
export function ReliabilitySpecimen({ role }: { role: Role }) {
	const curves = ALL_PASS[role];
	return (
		<Panel
			title="All Pass"
			label="All pass: the chance that all k attempts pass, without and with the plugin."
			x={K}
			y={RATE}
			xLabel="Attempts"
			endLabels
			legend={
				<span class="flex items-center gap-3 text-muted-foreground">
					<span class="flex items-center gap-1.5">
						<span class={DOT.reference} />
						Baseline
					</span>
					<span class="flex items-center gap-1.5">
						<span class={DOT.subject} />
						Plugin
					</span>
				</span>
			}
			marks={scales => {
				const baseline = pointsOf(scales, curves.baseline);
				const plugin = pointsOf(scales, curves.plugin);
				const [baselineEnd] = baseline.toReversed();
				const [pluginEnd] = plugin.toReversed();
				return (
					<>
						<Lines
							lines={[
								{ points: baseline, class: 'stroke-muted-foreground' },
								{ points: plugin, class: 'stroke-foreground' },
							]}
						/>
						{baseline.map(([left, top]) => (
							<At left={left} top={top} class={DOT.reference} />
						))}
						{plugin.map(([left, top]) => (
							<At left={left} top={top} class={DOT.subject} />
						))}
						{typeof baselineEnd === 'undefined' ? null : (
							<At
								left={baselineEnd[0] + 8}
								top={baselineEnd[1]}
								class="text-muted-foreground"
							>
								{formatRate(curves.baseline.at(-1) ?? 0)}
							</At>
						)}
						{typeof pluginEnd === 'undefined' ? null : (
							<At left={pluginEnd[0] + 8} top={pluginEnd[1]} class="font-medium">
								{formatRate(curves.plugin.at(-1) ?? 0)}
							</At>
						)}
					</>
				);
			}}
		/>
	);
}

function pointsOf(scales: Scales, rates: readonly number[]) {
	return rates.map((rate, index) => [scales.x(index + 1), scales.y(rate)] as const);
}

function titleOf(role: Role) {
	switch (role) {
		case 'target':
			return 'Targets';
		case 'canary':
			return 'Canaries';
	}
}
