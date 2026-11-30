import { roleLabel, type RoleVerdict } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { Shift } from '#html/client/ui/charts.tsx';
import { FACET_ROW, FacetCell } from '#html/client/ui/facet.tsx';
import { formatChange, formatRate, TONE, VERDICT_TONE } from '#html/client/ui/format.ts';
import { Popover } from '#html/client/ui/popover.tsx';

import { domainOf, type Domain } from './domain.ts';
import { IntervalAxis, IntervalKey, IntervalPlot } from './plot.tsx';

export type { Domain } from './domain.ts';

export interface VerdictRow {
	/** Unique on the page. */
	readonly id: string;
	/** The role; the table bands the rows of a role when they carry an arm. */
	readonly label: string;
	readonly arm?: string;
	readonly verdict: RoleVerdict;
}

interface VerdictTableProps {
	readonly rows: readonly VerdictRow[];
	readonly domain: Domain;
	/** What the means compare, such as `Control → Treatment`. */
	readonly means: string;
	/** Whether the key of the marks sits under the table; only the first table of the page carries it. */
	readonly keyed: boolean;
}

/** The axis that every verdict table of the page shares, from every bound and every floor. */
export function verdictDomain(verdicts: readonly RoleVerdict[]) {
	return domainOf(
		verdicts.flatMap(({ interval, margin }) =>
			typeof interval === 'undefined' ? [-margin] : [-margin, interval.lower, interval.upper],
		),
	);
}

/**
 * One line for each verdict: the means, the interval of the change against its floor, and the verdict.
 * Rows with an arm are faceted by their role.
 */
export function VerdictTable({ rows, domain, means, keyed }: VerdictTableProps) {
	const faceted = rows.some(({ arm }) => typeof arm !== 'undefined');
	return (
		<table class="w-full text-sm whitespace-nowrap">
			{keyed ? (
				<caption class="caption-bottom pt-3">
					<IntervalKey />
				</caption>
			) : null}
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-9 align-bottom">
					{faceted ? <th class="pr-5 pb-2 font-medium">Role</th> : null}
					<th class="pr-5 pb-2 font-medium">{faceted ? 'Arm' : 'Comparison'}</th>
					<th
						class="pr-5 pb-2 text-right font-medium"
						title="The cases that the verdict counts out of every case of the role."
					>
						Cases
					</th>
					<th class="pr-5 pb-2 font-medium">{means}</th>
					<th class="w-full px-10 pb-2 font-normal">
						<IntervalAxis domain={domain} />
					</th>
					<th class="pb-2 font-medium">Verdict</th>
				</tr>
			</thead>
			{[
				...Map.groupBy(rows, ({ label, arm }) => (typeof arm === 'undefined' ? '' : label)),
			].map(([facet, members]) => (
				<tbody>
					{members.map((row, index) => (
						<VerdictLine
							row={row}
							domain={domain}
							lead={
								facet !== '' && index === 0 ? (
									<FacetCell label={facet} span={members.length} />
								) : null
							}
						/>
					))}
				</tbody>
			))}
		</table>
	);
}

function VerdictLine({
	row: { id, label, arm, verdict },
	domain,
	lead,
}: {
	row: VerdictRow;
	domain: Domain;
	/** The cell of the facet, which only its first row carries. */
	lead: JSX.Element;
}) {
	const { cases, excluded, referenceMean, subjectMean, margin, interval, estimate } = verdict;
	const title = typeof arm === 'undefined' ? label : `${arm} ${label}`;
	return (
		<tr class={`h-9 ${FACET_ROW}`}>
			{lead}
			<td class="pr-5 font-medium">{arm ?? label}</td>
			<td class="pr-5 text-right">
				{cases}
				<span class="text-muted-foreground">/{cases + excluded.length}</span>
			</td>
			<td class="pr-5">
				<Shift from={referenceMean} to={subjectMean} />
			</td>
			<td class="px-10">
				<IntervalPlot
					domain={domain}
					margin={margin}
					interval={interval}
					estimate={estimate}
					verdict={verdict.verdict}
				/>
			</td>
			<td>
				<Popover
					id={`verdict-${id}`}
					label={`Explain the verdict for the ${title.toLowerCase()}.`}
					class={`${VERDICT_TONE[verdict.verdict].badge} font-semibold tracking-wide`}
					trigger={verdict.verdict}
				>
					<VerdictCard label={label} arm={arm} verdict={verdict} />
				</Popover>
			</td>
		</tr>
	);
}

/** What the verdict tested, beyond what its row shows. */
function VerdictCard({
	label,
	arm,
	verdict,
}: {
	label: string;
	arm: string | undefined;
	verdict: RoleVerdict;
}) {
	const { test, margin, excluded, detectable } = verdict;
	return (
		<div class="w-80 space-y-3 text-sm whitespace-normal">
			<div class="flex items-baseline gap-2">
				<span class="text-[15px] font-semibold">{label}</span>
				{typeof arm === 'undefined' ? null : (
					<span class="text-muted-foreground">{arm}</span>
				)}
				<span
					class={`ml-auto ${VERDICT_TONE[verdict.verdict].badge} font-semibold tracking-wide`}
				>
					{verdict.verdict}
				</span>
			</div>
			<div class="flex gap-1.5">
				<span class={TONE.neutral}>{testName(test)}</span>
				<span class={TONE.neutral}>Floor {formatChange(-margin)}</span>
			</div>
			<p class="text-muted-foreground">{testText(test, margin)}</p>
			{typeof detectable === 'undefined' ? null : (
				<dl class="grid grid-cols-[auto_1fr] gap-x-4">
					<dt class="text-muted-foreground">Detectable</dt>
					<dd>{formatChange(detectable)} from the floor at 80% power</dd>
				</dl>
			)}
			{excluded.length > 0 ? (
				<p class="text-muted-foreground">
					Excluded without a completed run on both sides:{' '}
					<span class="font-mono">{excluded.join(', ')}</span>
				</p>
			) : null}
		</div>
	);
}

function testName(test: RoleVerdict['test']) {
	switch (test) {
		case 'superiority':
			return 'Superiority';
		case 'non-inferiority':
			return 'Non-Inferiority';
		case 'non-regression':
			return 'Non-Regression';
	}
}

function testText(test: RoleVerdict['test'], margin: number) {
	switch (test) {
		case 'superiority':
			return `The treatment improves on the control only when the whole interval lies above ${formatChange(-margin)}.`;
		case 'non-inferiority':
			return `The treatment holds when the whole interval lies above ${formatChange(-margin)}. It is then at most ${formatRate(margin)} worse than the control.`;
		case 'non-regression':
			return `The current run holds when the whole interval lies above ${formatChange(-margin)} of the pin.`;
	}
}

/** A badge for each verdict, as the summary lines show them: the role, then the verdict. */
export function VerdictBadges({ verdicts }: { verdicts: readonly RoleVerdict[] }) {
	return (
		<span class="flex gap-2">
			{verdicts.map(verdict => (
				<VerdictBadge verdict={verdict} />
			))}
		</span>
	);
}

function VerdictBadge({ verdict }: { verdict: RoleVerdict }) {
	return (
		<span class={VERDICT_TONE[verdict.verdict].badge}>
			<span class="font-normal">{roleTitle(verdict)}</span>
			<span class="font-semibold tracking-wide">{verdict.verdict}</span>
		</span>
	);
}

export function roleTitle({ role }: RoleVerdict) {
	const label = roleLabel(role);
	return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}
