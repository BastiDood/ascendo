import { formatCompact, formatDollars } from '@ascendo/format';
import {
	absoluteLabel,
	policyLabel,
	comparisonReason,
	conditionLabel,
	enforcementFindings,
	knownTotal,
	type EnforcementIssue,
	roleTitle,
	type Report,
} from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import { TONE_CAUTION, TONE_NEGATIVE } from '@ascendo/ui/tone.ts';
import type { JSX } from '@solidjs/web';
import { fsum } from 'd3-array';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { PILL_BUTTON, CRITICAL, ELEVATED_BADGE, UNRESOLVED } from '#render/page/ui/marks.ts';
import { tokenCount } from '#render/page/ui/tokens.ts';

import { kindsOf, Usage } from './usage.tsx';

/**
 * What the invocation ran and spent on one strip: the cases, the runs, and their cost. A mean score
 * would mix the roles, which test different hypotheses. The verdicts therefore give the means of each
 * role. The cost adds up only when every kind of session has a price. The tokens add up only within
 * one harness.
 */
export function SummaryStrip({ report }: { report: Report }) {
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

	const { failed, unresolved } = enforcementFindings(report.cases);
	const casesWithGaps = new Set(
		unresolved
			.values()
			.filter(issue => 'grader' in issue)
			.map(({ case: id }) => id),
	);
	const visibleUnresolved = unresolved.filter(
		issue => 'grader' in issue || !casesWithGaps.has(issue.case),
	);

	const cases = fsum(roles, ({ plugin }) => plugin.cases);
	const excluded = fsum(roles, ({ plugin }) => plugin.excluded.length);
	const hasExcluded = excluded > 0;
	const { length: finished } = report.runs.filter(({ status }) => status !== 'interrupted');
	const { length: errored } = report.runs.filter(({ status }) => status === 'errored');

	const conditions = Map.groupBy(report.runs, ({ condition }) => condition)
		.entries()
		.map(([condition, members]) => ({
			condition,
			groups: Map.groupBy(members, ({ status }) => status),
		}))
		.toArray();

	const statuses = (['completed', 'blocked', 'errored', 'interrupted'] as const).filter(status =>
		conditions.some(({ groups }) => groups.has(status)),
	);

	const kinds = kindsOf(report);
	const cost = knownTotal(kinds.values().map(({ totals }) => totals.costUsd));
	const price = typeof cost === 'undefined' ? null : formatDollars(cost);
	const harnesses = new Set(kinds.values().map(({ harness }) => harness));

	return (
		<div class="contents @2xl/header:ml-auto @2xl/header:flex @2xl/header:flex-wrap @2xl/header:items-center @2xl/header:justify-end @2xl/header:gap-1.5">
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
											{id => (
												<code
													class={cn(
														TONE_CAUTION,
														'max-w-full whitespace-normal',
													)}
												>
													{id}
												</code>
											)}
										</For>
									</ListCell>
								</Show>
							</tr>
						)}
					</For>
				</Breakdown>
			</Figure>
			<Figure label="Runs" value={finished} count={errored} id="run-totals">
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
						<For each={statuses}>
							{status => {
								if (status === 'completed') return null;

								const entries = groups.get(status);
								if (typeof entries === 'undefined') return null;

								let outcome: string;
								let tone: string;
								switch (status) {
									case 'blocked':
										outcome = 'Blocked';
										tone = TONE_NEGATIVE;
										break;
									case 'errored':
										outcome = 'Errored';
										tone = TONE_NEGATIVE;
										break;
									case 'interrupted':
										outcome = 'Interrupted';
										tone = TONE_CAUTION;
										break;
								}

								return (
									<Breakdown
										title={`${outcome} ${conditionLabel(condition)} Runs`}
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

			<div class="flex flex-wrap gap-1 empty:hidden">
				<For each={['failed', 'unresolved'] as const}>
					{kind => {
						const issues = kind === 'failed' ? failed : visibleUnresolved;
						if (issues.length === 0) return null;

						let label: string;
						let tone: string;
						let icon: string;
						if (kind === 'failed') {
							label = 'Grader Requirements Failed';
							tone = TONE_NEGATIVE;
							icon = CRITICAL;
						} else {
							label = 'Unresolved Evidence';
							tone = ELEVATED_BADGE;
							icon = UNRESOLVED;
						}

						return (
							<Popover
								id={`summary-${kind}`}
								label={`${label}: ${issues.length}`}
								class={cn(PILL_BUTTON, 'h-6')}
								trigger={
									<Badge class={tone} title={label}>
										<Icon class={icon} label={label} />
										{issues.length}
									</Badge>
								}
							>
								<Breakdown
									title={label}
									headings={['Case', 'Grader', 'Requirement']}
								>
									<For each={issues}>{issue => <IssueRow issue={issue} />}</For>
								</Breakdown>
							</Popover>
						);
					}}
				</For>
			</div>
		</div>
	);
}

function IssueRow({ issue }: { issue: EnforcementIssue }) {
	const name = (
		<td>
			<code>{issue.case}</code>
		</td>
	);

	if ('blocked' in issue) {
		return (
			<tr>
				{name}
				<td colspan={2}>Blocked {issue.blocked.map(attempt => `#${attempt}`).join(' ')}</td>
			</tr>
		);
	}

	if (!('grader' in issue)) {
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
		const { policy, reason } = issue;
		evidence = (
			<>
				{policyLabel(policy)}
				<Show when={reason} keyed>
					{reason => <div class="text-muted-foreground">{comparisonReason(reason)}</div>}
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
			<td>{evidence}</td>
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
		<table class="w-full text-right text-xs not-first:mt-5 [&_code]:wrap-anywhere [&_tr>:first-child]:text-left [&_tr>:not(:first-child)]:pl-4">
			<caption class={POPOVER_TITLE}>{title}</caption>
			<thead>
				<tr>
					<For each={headings}>
						{heading => (
							<th
								scope="col"
								class="pb-1.5 font-medium text-muted-foreground capitalize"
							>
								{heading}
							</th>
						)}
					</For>
				</tr>
			</thead>
			<tbody class="[&_td]:border-t [&_td]:py-1.5">{children}</tbody>
		</table>
	);
}

function ListCell({ children }: { children: JSX.Element }) {
	return (
		<td>
			<span class="flex flex-wrap justify-end gap-1">{children}</span>
		</td>
	);
}
