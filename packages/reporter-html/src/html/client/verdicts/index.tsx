import type { Role, RoleVerdict, RunRecord } from '@ascendo/core';
import type { JSX } from '@solidjs/web';

import { Shift } from '#html/client/ui/charts.tsx';
import { FACET_ROW, FacetCell } from '#html/client/ui/facet.tsx';
import { armLabel, formatChange, roleTitle, TONE, VERDICT_TONE } from '#html/client/ui/format.ts';
import { Popover } from '#html/client/ui/popover.tsx';

import { domainOf, type Domain } from './domain.ts';
import { IntervalAxis, IntervalKey, IntervalPlot } from './plot.tsx';

/** The verdict of one arm of a role. */
export interface ArmVerdict {
	readonly arm: RunRecord['arm'];
	readonly verdict: RoleVerdict;
}

/** The verdicts of a role, one for each arm, in the order of their rows. */
export interface RoleFacet {
	readonly role: Role;
	readonly arms: readonly ArmVerdict[];
}

interface TableProps {
	/** Makes the IDs of the popovers of the table unique on the page. */
	readonly idPrefix: string;
	readonly domain: Domain;
	/** What the means compare, such as `Control → Treatment`. */
	readonly means: string;
	/** Whether the key of the marks sits under the table; only the first table of the page carries it. */
	readonly keyed: boolean;
}

interface VerdictTableProps extends TableProps {
	readonly verdicts: readonly RoleVerdict[];
}

interface FacetedVerdictTableProps extends TableProps {
	readonly facets: readonly RoleFacet[];
}

/** The axis that every verdict table of the page shares, from every bound and every floor. */
export function verdictDomain(verdicts: readonly RoleVerdict[]) {
	return domainOf(
		verdicts.flatMap(({ interval, margin }) =>
			typeof interval === 'undefined' ? [-margin] : [-margin, interval.lower, interval.upper],
		),
	);
}

/** One line for each role: the means, the interval of the change against its floor, and the verdict. */
export function VerdictTable({ idPrefix, domain, means, keyed, verdicts }: VerdictTableProps) {
	return (
		<VerdictFrame
			domain={domain}
			means={means}
			keyed={keyed}
			leading={<th class={HEAD}>Role</th>}
		>
			<tbody class="divide-y divide-border">
				{verdicts.map(verdict => (
					<tr class="h-9">
						<td class="pr-5 font-medium">{roleTitle(verdict.role)}</td>
						<VerdictCells
							id={`${idPrefix}-${verdict.role}`}
							title={roleTitle(verdict.role)}
							verdict={verdict}
							domain={domain}
						/>
					</tr>
				))}
			</tbody>
		</VerdictFrame>
	);
}

/** One line for each arm of each role, faceted by the role. */
export function FacetedVerdictTable({
	idPrefix,
	domain,
	means,
	keyed,
	facets,
}: FacetedVerdictTableProps) {
	return (
		<VerdictFrame
			domain={domain}
			means={means}
			keyed={keyed}
			leading={
				<>
					<th class={HEAD}>Role</th>
					<th class={HEAD}>Arm</th>
				</>
			}
		>
			{facets.map(({ role, arms }) => (
				<tbody>
					{arms.map(({ arm, verdict }, index) => (
						<tr class={`h-9 ${FACET_ROW}`}>
							{index === 0 ? (
								<FacetCell span={arms.length}>{roleTitle(role)}</FacetCell>
							) : null}
							<td class="pr-5 font-medium">{armLabel(arm)}</td>
							<VerdictCells
								id={`${idPrefix}-${arm}-${role}`}
								title={`${armLabel(arm)} ${roleTitle(role)}`}
								verdict={verdict}
								domain={domain}
							/>
						</tr>
					))}
				</tbody>
			))}
		</VerdictFrame>
	);
}

const HEAD = 'pr-5 pb-2 font-medium';

interface FrameProps {
	readonly domain: Domain;
	readonly means: string;
	readonly keyed: boolean;
	/** The header cells of the columns that name a row. */
	readonly leading: JSX.Element;
	readonly children: JSX.Element;
}

/** The table around the lines: its key, its header, and its axis. */
function VerdictFrame({ domain, means, keyed, leading, children }: FrameProps) {
	return (
		<table class="w-full text-sm whitespace-nowrap">
			{keyed ? (
				<caption class="caption-bottom pt-3">
					<IntervalKey />
				</caption>
			) : null}
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="h-9 align-bottom">
					{leading}
					<th
						class={`${HEAD} text-right`}
						title="The verdict counts these cases out of every case of the role."
					>
						Cases
					</th>
					<th class={HEAD}>{means}</th>
					<th class="w-full px-10 pb-2 font-normal">
						<IntervalAxis domain={domain} />
					</th>
					<th class="pb-2 font-medium">Verdict</th>
				</tr>
			</thead>
			{children}
		</table>
	);
}

interface CellsProps {
	/** Unique on the page. */
	readonly id: string;
	/** What the line compares, such as `Control Targets`. */
	readonly title: string;
	readonly verdict: RoleVerdict;
	readonly domain: Domain;
}

/** The cells of a line after the ones that name it. */
function VerdictCells({ id, title, verdict, domain }: CellsProps) {
	const { cases, excluded, referenceMean, subjectMean, margin, interval, estimate } = verdict;
	return (
		<>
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
					class={VERDICT_TONE[verdict.verdict].mark}
					trigger={verdict.verdict}
				>
					<VerdictCard verdict={verdict} />
				</Popover>
			</td>
		</>
	);
}

/** What the verdict tested, beyond what its line shows. */
function VerdictCard({ verdict }: { verdict: RoleVerdict }) {
	const { test, margin, excluded, detectable } = verdict;
	return (
		<div class="w-80 space-y-3 text-sm whitespace-normal">
			<div class="flex gap-1.5">
				<span class={TONE.neutral}>{testName(test)}</span>
				<span class={TONE.neutral}>Floor {formatChange(-margin)}</span>
			</div>
			<p class="text-muted-foreground">{testText(test)}</p>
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

/** What the test asks of the interval; the floor badge beside it gives the number. */
function testText(test: RoleVerdict['test']) {
	switch (test) {
		case 'superiority':
			return 'The treatment improves on the control only when the whole interval lies above the floor.';
		case 'non-inferiority':
			return 'The treatment holds when the whole interval lies above the floor. It is then at most as much worse than the control as the floor allows.';
		case 'non-regression':
			return `The current run holds when the whole interval lies above the floor. It improves on the pin when the whole interval lies above ${formatChange(0)}.`;
	}
}

/** A badge for each verdict, as the summary lines show them: the role, then the verdict. */
export function VerdictBadges({ verdicts }: { verdicts: readonly RoleVerdict[] }) {
	return (
		<span class="flex gap-2">
			{verdicts.map(({ role, verdict }) => (
				<span class={VERDICT_TONE[verdict].badge}>
					<span class="font-normal">{roleTitle(role)}</span>
					<span class="verdict">{verdict}</span>
				</span>
			))}
		</span>
	);
}
