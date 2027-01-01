import { formatChange, formatCount, formatRate, percentChangeSign } from '@ascendo/format';
import {
	conditionLabel,
	progressOf,
	roleTitle,
	type PinVerdict,
	type Report,
	type RoleVerdict,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { changeText, Shift } from '@ascendo/ui/charts.tsx';
import { IntervalAxis, IntervalPlot, type Domain } from '@ascendo/ui/interval.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_HEADING } from '@ascendo/ui/popover.tsx';
import { RoleLabel } from '@ascendo/ui/role.tsx';
import { TONE_CAUTION, TONE_NEUTRAL, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { VERDICT_TONE } from '@ascendo/ui/verdict.ts';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { ComparisonLabel } from '#render/page/ui/comparison.tsx';
import { COMPARED, PINNED_TO_CURRENT } from '#render/page/ui/labels.ts';

import { domainOf } from './domain.ts';
import { IntervalKey } from './key.tsx';

/** One comparison: what it compares and a verdict for each role. The verdicts go from the targets to the canaries. */
interface ComparisonGroup {
	/** Unique on the page, so that the popovers of its verdicts have unique IDs. */
	readonly key: string;
	/** The question that the comparison answers. */
	readonly title: string;
	/** Where the comparison happens: within this run, or in one condition across the pin. */
	readonly scope: string;
	/** The reference, then what it compares with the reference. */
	readonly compares: string;
	readonly verdicts: readonly ShownVerdict[];
}

type ShownVerdict = RoleVerdict | PinVerdict;

/**
 * Every comparison of the report that has a verdict, the reference first in each. Within this run, the
 * baseline against the plugin shows what the plugin adds. Against the pin, the baseline shows what
 * changed without the plugin. The plugin shows what changed with it, which decides the exit code.
 */
export function groupsOf({ verdicts, pin }: Report) {
	const groups: ComparisonGroup[] = [
		{
			key: 'effect',
			title: 'Plugin Effect',
			scope: 'This Run',
			compares: COMPARED,
			verdicts,
		},
	];
	if (typeof pin !== 'undefined') {
		groups.push(
			{
				key: 'pin-baseline',
				title: 'Change without the Plugin',
				scope: conditionLabel('baseline'),
				compares: PINNED_TO_CURRENT,
				verdicts: pin.baseline,
			},
			{
				key: 'pin-plugin',
				title: 'Change with the Plugin',
				scope: conditionLabel('plugin'),
				compares: PINNED_TO_CURRENT,
				verdicts: pin.plugin,
			},
		);
	}

	// Each list of verdicts already runs from the targets to the canaries.
	return groups.filter(({ verdicts }) => verdicts.length > 0);
}

/**
 * Each comparison under a header of its own, then one line for each role, all on one shared axis. The
 * header carries the comparison, so that a line only names its role.
 */
export function VerdictTable({
	groups,
	report,
}: {
	groups: readonly ComparisonGroup[];
	report: Report;
}) {
	const domain = domainOfGroups(groups);
	const showMean = groups.some(({ verdicts }) =>
		verdicts.some(({ measured }) => typeof measured !== 'undefined'),
	);
	return (
		<div class="overflow-x-auto">
			<table class="w-full text-xs whitespace-nowrap [&_tr>:first-child]:pl-3 [&_tr>*]:pr-3 [&_tr>:nth-last-child(2)]:px-3 @case-table/section:[&_tr>:nth-last-child(2)]:px-14">
				<caption class="caption-bottom pt-1.5">
					<IntervalKey confidence={report.confidence} />
				</caption>
				<thead class="text-left text-xs text-muted-foreground">
					<tr class="align-bottom *:pb-1 *:not-nth-last-2:font-medium">
						<th>Role</th>
						<th
							class="text-right"
							title="Cases included in the verdict out of all cases in this role."
						>
							Cases
						</th>
						<Show when={showMean}>
							<th>Mean Score</th>
						</Show>
						<th class="w-full font-normal">
							<span class="flex min-w-64 flex-col">
								<span class="text-center font-medium">Change in Mean Score</span>
								<IntervalAxis domain={domain} />
							</span>
						</th>
						<th>Verdict</th>
					</tr>
				</thead>
				<For each={groups}>
					{({ key, title, scope, compares, verdicts }) => (
						<tbody>
							<tr class="h-7 border-y bg-muted/40">
								<th
									scope="rowgroup"
									aria-label={`${title}. ${scope}: ${compares}.`}
									colspan={4 + Number(showMean)}
									class="text-left text-xs font-normal text-muted-foreground"
								>
									<ComparisonLabel
										compact
										title={title}
										scope={scope}
										compares={compares}
									/>
								</th>
							</tr>
							<For each={verdicts}>
								{verdict => (
									<tr class="border-b border-border/50 last:border-0">
										<td class="font-medium *:align-middle">
											<RoleLabel role={verdict.role}>
												{roleTitle(verdict.role)}
											</RoleLabel>
										</td>
										<VerdictCells
											id={`${key}-${verdict.role}`}
											title={`${roleTitle(verdict.role)}, ${title}`}
											verdict={verdict}
											showMean={showMean}
											domain={domain}
											report={report}
										/>
									</tr>
								)}
							</For>
						</tbody>
					)}
				</For>
			</table>
		</div>
	);
}

/** The axis of the table. Every bound and every floor of its verdicts decide it. */
function domainOfGroups(groups: readonly ComparisonGroup[]) {
	return domainOf(
		groups.flatMap(({ verdicts }) =>
			verdicts.flatMap(({ measured, margin }) =>
				typeof measured === 'undefined'
					? [-margin]
					: [-margin, measured.interval.lower, measured.interval.upper],
			),
		),
	);
}

/** The cells of a line after the ones that name it. */
function VerdictCells({ id, title, verdict, showMean, domain, report }: CellsProps) {
	const { cases, margin, measured } = verdict;
	const { length: excluded } = excludedOf(verdict);
	return (
		<>
			<td class="text-right tabular-nums">
				{cases}
				<span class="text-muted-foreground">/{cases + excluded}</span>
			</td>
			<Show when={showMean}>
				<td>
					<Show when={measured} keyed>
						{({ referenceMean, subjectMean }) => (
							<Means from={referenceMean} to={subjectMean} />
						)}
					</Show>
				</td>
			</Show>
			<td>
				<IntervalPlot
					domain={domain}
					floor={-margin}
					change={measured}
					fill={VERDICT_TONE[verdict.verdict].fill}
					confidence={report.confidence}
				/>
			</td>
			<td>
				<Popover
					id={`verdict-${id}`}
					label={`Explain the verdict for the ${title.toLowerCase()}.`}
					class={VERDICT_TONE[verdict.verdict].mark}
					trigger={verdict.verdict}
				>
					<VerdictCard verdict={verdict} report={report} />
				</Popover>
			</td>
		</>
	);
}

/** Both means. The canaries can lack a baseline score. */
function Means({ from, to }: { from: number | undefined; to: number | undefined }) {
	if (typeof to === 'undefined') return null;
	return typeof from === 'undefined' ? (
		<span title="The baseline mean is unavailable because at least one case lacks a measured baseline score.">
			{formatRate(to)}
		</span>
	) : (
		<Shift from={from} to={to} />
	);
}

/** What the verdict tested beyond what its line shows and how many attempts it used. */
function VerdictCard({ verdict, report }: Pick<CellsProps, 'verdict' | 'report'>) {
	const { test, margin, cases, attempts } = verdict;
	const { label, title, tone, icon } = stateOf(verdict, report);
	const excluded = excludedOf(verdict);
	return (
		<div class="flex min-w-max flex-col gap-3 [&>div:first-child]:-mx-3 [&>div:first-child]:-mt-3 text-xs whitespace-nowrap [&>div]:flex [&>div>*]:shrink-0 [&>div:not(:first-child)]:gap-1.5">
			<div class={cn(POPOVER_HEADING, 'items-center gap-2')}>
				<Badge class={tone} icon={icon} title={title}>
					{label}
				</Badge>
				<span title={testText(test)}>{testName(test)}</span>
			</div>
			<div>
				<Pill kind="Floor" tone="neutral">
					<ChangeValue delta={-margin} />
				</Pill>
				<Pill
					kind="Attempts per Case"
					tone="neutral"
					title="Number of attempts per case used to calculate the verdict."
				>
					<span class="font-semibold">{formatCount(attempts)}</span>
				</Pill>
				<Show when={'withinMargin' in verdict}>
					<Pill
						kind="Loss"
						tone="caution"
						title="The plugin lowered the mean score. The loss is proven to be smaller than the floor."
					>
						<span class="font-semibold">Below the Margin</span>
					</Pill>
				</Show>
			</div>
			<Show when={cases === 0}>
				<p>No new Attempts since this Pin.</p>
			</Show>
			<Show when={excluded.length > 0}>
				<div>
					<For each={excluded}>
						{id => (
							<Pill
								kind="Excluded"
								tone="caution"
								title="This case has too few new attempts since the pin to include in the verdict."
							>
								<span class="font-mono font-semibold">{id}</span>
							</Pill>
						)}
					</For>
				</div>
			</Show>
		</div>
	);
}

/** A change within a pill in the color that its badge would have. */
function ChangeValue({ delta }: { delta: number }) {
	return (
		<span class={cn('font-semibold', changeText(percentChangeSign(delta)))}>
			{formatChange(delta)}
		</span>
	);
}

/** Whether the attempts settled the role and what would help when they did not. */
function stateOf(verdict: ShownVerdict, report: Report) {
	// A comparison with the pin never adds attempts. No advice about them helps.
	if (verdict.test === 'non-regression') {
		return verdict.verdict === 'INCONCLUSIVE' ? UNDECIDED : DECIDED;
	}
	switch (progressOf(report, verdict)) {
		case 'decided':
			return DECIDED;
		case 'stopped':
			return { ...UNDECIDED, title: 'The Role has incomplete Evidence for a Verdict.' };
		case 'lite':
			return {
				label: 'Undecided in Lite',
				title: 'A `full` run can add attempts. More root cases help more.',
				tone: TONE_NEUTRAL,
				icon: 'icon-[lucide--circle-pause]',
			};
		case 'full':
			return {
				label: 'Run Limit Reached',
				title: 'Add root cases or raise `maxRuns`.',
				tone: TONE_CAUTION,
				icon: 'icon-[lucide--circle-pause]',
			};
		case 'cases':
			return {
				label: 'Needs More Cases',
				title: 'Even a perfect plugin falls short at this limit. Add root cases or raise `maxRuns`.',
				tone: TONE_CAUTION,
				icon: 'icon-[lucide--list-plus]',
			};
	}
}

const DECIDED = {
	label: 'Decided',
	title: 'The attempts prove the verdict.',
	tone: TONE_POSITIVE,
	icon: 'icon-[lucide--circle-check]',
};
const UNDECIDED = {
	label: 'Undecided',
	title: 'The attempts prove no verdict.',
	tone: TONE_NEUTRAL,
	icon: 'icon-[lucide--circle-pause]',
};

/** Only a comparison with the pin can leave out cases. */
function excludedOf(verdict: ShownVerdict) {
	return verdict.test === 'non-regression' ? verdict.excluded : [];
}

function testName(test: ShownVerdict['test']) {
	switch (test) {
		case 'superiority':
			return 'Superiority';
		case 'non-inferiority':
			return 'Non-Inferiority';
		case 'non-regression':
			return 'Non-Regression';
	}
}

/** What the test asks of the interval. The pill of the floor gives the number. */
function testText(test: ShownVerdict['test']) {
	switch (test) {
		case 'superiority':
			return 'The plugin improves on the baseline only when the whole interval lies above the floor.';
		case 'non-inferiority':
			return 'The plugin holds when the whole interval lies above the floor. It is then at most as much worse than the baseline as the floor allows.';
		case 'non-regression':
			return `The current run holds when the whole interval lies above the floor. It improves on the pin when the whole interval lies above ${formatChange(0)}.`;
	}
}

interface CellsProps {
	readonly showMean: boolean;
	/** Unique on the page. */
	readonly id: string;
	/** What the line compares, such as `Baseline Targets`. */
	readonly title: string;
	readonly verdict: ShownVerdict;
	readonly domain: Domain;
	readonly report: Report;
}

/** The folded section pairs each Role with its Verdict. */
export function VerdictBadges({ verdicts }: { verdicts: readonly RoleVerdict[] }) {
	return (
		<For each={verdicts}>
			{({ role, verdict }) => (
				<Pill tone="neutral" kind={<RoleLabel role={role}>{roleTitle(role)}</RoleLabel>}>
					<span class={cn('font-semibold tracking-wide', VERDICT_TONE[verdict].fill)}>
						{verdict}
					</span>
				</Pill>
			)}
		</For>
	);
}
