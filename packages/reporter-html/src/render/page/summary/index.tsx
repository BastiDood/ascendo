import { formatChange, formatCompact, formatDollars } from '@ascendo/format';
import {
	absoluteLabel,
	policyLabel,
	comparisonReason,
	conditionLabel,
	erroredRuns,
	knownTotal,
	prerequisiteGroups,
	type PrerequisiteGroup,
	type EnforcementIssue,
	roleTitle,
	type SummaryIssues,
	type Report,
	type RunRecord,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { DecisionBadge } from '@ascendo/ui/grader.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import {
	ELEVATED_BADGE,
	UNRESOLVED,
	TONE_CAUTION,
	TONE_NEGATIVE,
	TONE_NEUTRAL,
} from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { fsum } from 'd3-array';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { PILL_BUTTON, CRITICAL, OUTCOME_BLOCKED_ICON } from '#render/page/ui/marks.ts';
import { tokenCount } from '#render/page/ui/tokens.ts';

import { kindsOf, Usage } from './usage.tsx';

/**
 * What the invocation ran and spent on one strip: the cases, the runs, and their cost. A mean score
 * would mix the roles, which test different hypotheses. The verdicts therefore give the means of each
 * role. The cost adds up only when every kind of session has a price. The tokens add up only within
 * one harness.
 */
export function SummaryStrip({ report, issues }: { report: Report; issues: SummaryIssues }) {
	const roles = Map.groupBy(report.cases, ({ role }) => role)
		.entries()
		.map(([role, members]) => {
			const excluded = members
				.values()
				.filter(({ plugin }) => plugin.summary.runs === 0)
				.map(({ id }) => id)
				.toArray();
			return { role, plugin: { cases: members.length - excluded.length, excluded } };
		})
		.toArray();

	const { failed, pluginGaps, referenceGaps } = issues;
	const prerequisite = Map.groupBy(prerequisiteGroups(report.runs), ({ condition }) => condition);
	const baselinePrerequisites = prerequisite.get('baseline');
	const pluginPrerequisites = prerequisite.get('plugin');
	const cases = fsum(roles, ({ plugin }) => plugin.cases);
	const excluded = fsum(roles, ({ plugin }) => plugin.excluded.length);
	const hasExcluded = excluded > 0;
	const { length: totalRuns } = report.runs;
	const errors = erroredRuns(report.runs);
	const errored = errors?.errored ?? 0;

	const conditions = Map.groupBy(report.runs, ({ condition }) => condition)
		.entries()
		.map(([condition, members]) => ({
			condition,
			groups: Map.groupBy(members, runKind),
		}))
		.toArray();

	const statuses = (
		['Completed', 'Blocked', 'Errored', 'Vote Error', 'Unavailable', 'Interrupted'] as const
	).filter(status => conditions.some(({ groups }) => groups.has(status)));

	const kinds = kindsOf(report);
	const cost = knownTotal(kinds.values().map(({ totals }) => totals.costUsd));
	const price = typeof cost === 'undefined' ? null : formatDollars(cost);
	const harnesses = new Set(kinds.values().map(({ harness }) => harness));

	return (
		<div class="flex items-center gap-1.5 *:shrink-0 @max-4xl/header:flex-wrap">
			<Figure label="Cases" value={cases} count={excluded} id="summary-case-totals">
				<Breakdown
					title="Plugin Cases"
					headings={hasExcluded ? ['Role', 'Counted', 'Excluded'] : ['Role', 'Counted']}
				>
					<For each={roles}>
						{({ role, plugin }) => (
							<tr>
								<td>{roleTitle(role)}</td>
								<td>{plugin.cases}</td>
								<Show when={hasExcluded}>
									<ListCell>
										<For each={plugin.excluded}>
											{id => <code class={TONE_CAUTION}>{id}</code>}
										</For>
									</ListCell>
								</Show>
							</tr>
						)}
					</For>
				</Breakdown>
			</Figure>
			<Figure label="Runs" value={totalRuns} count={errored} id="run-totals">
				<Breakdown title="Runs by Condition" headings={['Condition', ...statuses]}>
					<For each={conditions}>
						{({ condition, groups }) => (
							<tr>
								<td>{conditionLabel(condition)}</td>
								<For each={statuses}>
									{status => {
										const entries = groups.get(status);
										return <td>{entries?.length ?? 0}</td>;
									}}
								</For>
							</tr>
						)}
					</For>
				</Breakdown>
				<For each={conditions}>
					{({ condition, groups }) => (
						<For each={['Errored', 'Vote Error', 'Interrupted'] as const}>
							{status => {
								const tone = runTone({ status });
								const entries = groups.get(status);
								return typeof entries === 'undefined' ? null : (
									<Breakdown
										title={`${conditionLabel(condition)} Runs (${status})`}
										headings={['Case', 'Attempts']}
									>
										<For
											each={Map.groupBy(entries, ({ case: id }) => id)
												.entries()
												.toArray()}
										>
											{([id, attempts]) => (
												<tr>
													<td>
														<code>{id}</code>
													</td>
													<ListCell>
														<For each={attempts}>
															{({ attempt }) => (
																<Badge class={tone}>
																	#{attempt}
																</Badge>
															)}
														</For>
													</ListCell>
												</tr>
											)}
										</For>
									</Breakdown>
								);
							}}
						</For>
					)}
				</For>
				<Show when={baselinePrerequisites} keyed>
					{groups => (
						<div class="grid gap-2 @4xl/header:min-w-max">
							<h2 class="border-b pb-1.5 font-semibold">Baseline Blocking Graders</h2>
							<PrerequisiteBreakdown groups={groups} />
						</div>
					)}
				</Show>
			</Figure>
			<Show when={kinds.length > 0}>
				<Popover
					id="usage"
					placement="across"
					label="Open the usage of each kind of session."
					class="flex hover:bg-muted"
					trigger={
						<Pill kind={price === null ? 'Usage' : 'Cost'} tone="neutral">
							<Show when={price}>
								<span class="font-semibold">{price}</span>
							</Show>
							<span class="icon-[lucide--chevron-down] max-h-lh text-muted-foreground" />
						</Pill>
					}
				>
					<Show when={harnesses.size === 1}>
						<div class={POPOVER_TITLE}>
							Tokens {formatCompact(fsum(kinds, ({ totals }) => tokenCount(totals)))}
						</div>
					</Show>
					<Usage report={report} />
				</Popover>
			</Show>

			<div class="flex gap-1 empty:hidden">
				<IssueSummary
					id="failed"
					label="Grader Requirements Failed"
					tone={TONE_NEGATIVE}
					icon={CRITICAL}
					issues={failed}
				/>
				<Show when={pluginPrerequisites} keyed>
					{groups => {
						const blocked = fsum(groups, ({ status, runs }) =>
							status === 'blocked' ? runs : 0,
						);
						const unscored = fsum(groups, ({ status, runs }) =>
							status === 'interrupted' ? runs : 0,
						);
						return (
							<Popover
								id="plugin-blocking-graders"
								label={`Show why ${blocked} Plugin ${blocked === 1 ? 'Run was' : 'Runs were'} Blocked and ${unscored} ended without a score.`}
								class={cn(PILL_BUTTON, 'h-6 gap-1')}
								trigger={
									<>
										<Show when={blocked > 0}>
											<Badge
												class={TONE_NEGATIVE}
												title="Blocked Plugin Runs"
											>
												<Icon
													class={OUTCOME_BLOCKED_ICON}
													label="Blocked"
												/>
												{blocked}
											</Badge>
										</Show>
										<Show when={unscored > 0}>
											<Badge
												class={ELEVATED_BADGE}
												title="Plugin Runs ended without a score because Blocking Grader Evidence was Unavailable."
											>
												<Icon class={UNRESOLVED} label="Unscored" />
												{unscored}
											</Badge>
										</Show>
									</>
								}
							>
								<div class={POPOVER_TITLE}>Plugin Blocking Graders</div>
								<PrerequisiteBreakdown groups={groups} />
							</Popover>
						);
					}}
				</Show>
				<IssueSummary
					id="plugin-gaps"
					label="Unresolved Plugin Evidence"
					tone={ELEVATED_BADGE}
					icon={UNRESOLVED}
					issues={pluginGaps}
				/>
				<IssueSummary
					id="reference-gaps"
					label="Unresolved Comparison Requirements"
					tone={TONE_NEUTRAL}
					icon={UNRESOLVED}
					issues={referenceGaps}
				/>
			</div>
		</div>
	);
}

const runTone = tv({
	variants: {
		status: {
			Interrupted: TONE_CAUTION,
			Errored: TONE_NEGATIVE,
			'Vote Error': TONE_NEGATIVE,
		},
	},
});

function runKind(run: RunRecord) {
	switch (run.status) {
		case 'completed':
			return 'Completed';
		case 'blocked':
			return 'Blocked';
		case 'errored':
			return 'Errored';
		case 'interrupted':
			if (run.reason === 'prerequisite') return 'Unavailable';
			return run.reason === 'vote-error' ? 'Vote Error' : 'Interrupted';
	}
}

function PrerequisiteBreakdown({ groups }: { groups: readonly PrerequisiteGroup[] }) {
	return (
		<div class="grid gap-x-4 gap-y-2 text-xs *:col-span-full *:grid *:grid-cols-subgrid @4xl/header:min-w-max @4xl/header:grid-cols-[max-content_minmax(max-content,1fr)_max-content_max-content] @4xl/header:whitespace-nowrap">
			<For each={groups}>
				{({ case: owner, graders, cases, runs, status }) => {
					const blocked = status === 'blocked';
					return (
						<details class="group/cause rounded-md border [&::details-content]:col-span-full [&>summary]:col-span-full @4xl/header:[&>summary]:grid-cols-subgrid">
							<summary class="grid cursor-pointer list-none items-center rounded-md px-3 py-2 select-none hover:bg-muted/40 @max-4xl/header:grid-cols-[1fr_auto] @max-4xl/header:gap-2 @max-4xl/header:wrap-anywhere @max-4xl/header:[&>code]:col-span-full @max-4xl/header:[&>span:nth-child(3)]:col-span-full @max-4xl/header:*:last:col-start-2 @max-4xl/header:*:last:row-start-1">
								<span class="flex items-center gap-2 *:shrink-0">
									<span
										aria-hidden="true"
										class="icon-[lucide--chevron-right] text-muted-foreground group-open/cause:rotate-90"
									/>
									{blocked ? (
										<Badge class={TONE_NEGATIVE} icon={OUTCOME_BLOCKED_ICON}>
											Blocked
										</Badge>
									) : (
										<Badge class={ELEVATED_BADGE} icon={UNRESOLVED}>
											Unscored
										</Badge>
									)}
								</span>
								<code class="font-semibold">{owner}</code>
								<span class="flex items-center gap-4 text-muted-foreground *:flex *:items-center *:gap-2 @max-4xl/header:flex-wrap @max-4xl/header:gap-2 @4xl/header:*:shrink-0">
									<For each={graders}>
										{id => (
											<span>
												<Show when={!blocked}>
													<DecisionBadge decision="unavailable" />
												</Show>
												<code>{id}</code>
											</span>
										)}
									</For>
								</span>
								<span class="flex justify-end gap-1.5 tabular-nums *:shrink-0">
									<Pill
										compact
										kind={cases.size === 1 ? 'Case' : 'Cases'}
										tone="neutral"
									>
										{cases.size}
									</Pill>
									<Pill compact kind={runs === 1 ? 'Run' : 'Runs'} tone="neutral">
										{runs}
									</Pill>
								</span>
							</summary>
							<ul class="divide-y border-t *:flex *:items-center *:gap-2 *:px-3 *:py-2 [&_a]:grow @max-4xl/header:*:flex-wrap @max-4xl/header:wrap-anywhere @max-4xl/header:[&_li>span]:flex-wrap @4xl/header:[&_li>*]:shrink-0">
								<For each={cases.entries().toArray()}>
									{([id, attempts]) => (
										<li>
											<a
												class="underline underline-offset-2"
												href={`#case-${encodeURIComponent(id)}`}
											>
												<code>{id}</code>
											</a>
											<span class="flex gap-1 tabular-nums">
												<For each={attempts}>
													{({ attempt }) => (
														<Badge
															class={TONE_NEUTRAL}
															title={`Attempt #${attempt}`}
														>
															#{attempt}
														</Badge>
													)}
												</For>
											</span>
										</li>
									)}
								</For>
							</ul>
						</details>
					);
				}}
			</For>
		</div>
	);
}

function IssueSummary({
	id,
	label,
	tone,
	icon,
	issues,
}: {
	id: string;
	label: string;
	tone: string;
	icon: string;
	issues: readonly EnforcementIssue[];
}) {
	return (
		<Show when={issues.length > 0}>
			<Popover
				id={`summary-${id}`}
				label={`${label}: ${issues.length}`}
				class={cn(PILL_BUTTON, 'h-6')}
				trigger={
					<Badge class={tone} title={label}>
						<Icon class={icon} label={label} />
						{issues.length}
					</Badge>
				}
			>
				<Breakdown title={label} headings={['Case', 'Grader', 'Requirement']}>
					<For each={issues}>{issue => <IssueRow issue={issue} />}</For>
				</Breakdown>
			</Popover>
		</Show>
	);
}

function IssueRow({ issue }: { issue: EnforcementIssue }) {
	const name = (
		<td>
			<code>{issue.case}</code>
		</td>
	);

	if (typeof issue.grader === 'undefined') {
		return (
			<tr>
				{name}
				<td colspan={2}>No Plugin Run counted.</td>
			</tr>
		);
	}

	let evidence: JSX.Element;
	if ('runs' in issue) {
		evidence = absoluteLabel(issue.policy);
	} else {
		const { policy } = issue;
		const reason = 'reason' in issue ? issue.reason : null;
		const ceiling = 'ceiling' in issue ? issue.ceiling : null;
		evidence = (
			<>
				{policyLabel(policy)}
				<Show when={reason} keyed>
					{cause => <span class="text-muted-foreground">{comparisonReason(cause)}</span>}
				</Show>
				<Show when={typeof ceiling === 'number' && formatChange(ceiling)} keyed>
					{limit => (
						<span class="text-muted-foreground">
							The maximum possible Change is {limit}.
						</span>
					)}
				</Show>
			</>
		);
	}

	return (
		<tr>
			{name}
			<td>
				<code>{issue.grader}</code>
			</td>
			<td class="*:ml-2">{evidence}</td>
		</tr>
	);
}

function Figure({
	label,
	count,
	value,
	id,
	children,
}: {
	label: 'Cases' | 'Runs';
	count: number;
	value: number;
	id: string;
	children: JSX.Element;
}) {
	let detail: string;
	let tone: string;
	if (label === 'Cases') {
		detail = `${count} Excluded`;
		tone = 'text-caution';
	} else {
		detail = `${count} Errored`;
		tone = 'text-loss';
	}

	return (
		<Popover
			id={id}
			label={count > 0 ? `${label}: ${value}, ${detail}` : `${label}: ${value}`}
			class="flex hover:bg-muted"
			panelClass="[&>table+table]:mt-5 [&>table+div]:mt-4"
			trigger={
				<Pill kind={label} tone="neutral">
					<span class="font-semibold">{value}</span>
					<Show when={count > 0}>
						<span class={cn('border-l pl-1.5 font-medium', tone)}>{detail}</span>
					</Show>
					<span class="icon-[lucide--chevron-down] max-h-lh text-muted-foreground" />
				</Pill>
			}
		>
			{children}
		</Popover>
	);
}

function Breakdown({
	title,
	headings,
	children,
}: {
	title: string;
	headings: readonly string[];
	children: JSX.Element;
}) {
	return (
		<table class="w-full text-right text-xs whitespace-nowrap [&_tr>:first-child]:text-left [&_tr>:not(:first-child)]:pl-4">
			<caption class={cn(POPOVER_TITLE, 'text-nowrap')}>{title}</caption>
			<thead class="text-muted-foreground capitalize">
				<tr class="*:pb-1.5 *:font-medium *:first:w-full">
					<For each={headings}>{heading => <th scope="col">{heading}</th>}</For>
				</tr>
			</thead>
			<tbody class="[&_td]:border-t [&_td]:py-1.5">{children}</tbody>
		</table>
	);
}

function ListCell({ children }: { children: JSX.Element }) {
	return (
		<td>
			<span class="flex justify-end gap-1 *:shrink-0">{children}</span>
		</td>
	);
}
