import { shortReportId, type Report } from '@ascendo/core';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { CaseLegend, CaseList } from './cases/index.tsx';
import { PinComparisonTable, PinIdentity, PinSummary, pinVerdictsOf } from './pin.tsx';
import { SettingsTable } from './settings/index.tsx';
import { SummaryStrip, totalsOf } from './summary.tsx';
import { formatDate, TONE } from './ui/format.ts';
import { Icon } from './ui/icon.tsx';
import { Popover } from './ui/popover.tsx';
import { roleTitle, VerdictBadges, verdictDomain, VerdictTable } from './verdicts/index.tsx';

/**
 * Static, and rendered only on the server. Every section starts open and folds into its title on
 * request.
 */
export function Page({ report }: { report: Report }) {
	const { pin } = report;
	const verdicts = report.mode === 'full' ? report.verdicts : [];
	const domain = verdictDomain([...verdicts, ...pinVerdictsOf(pin)]);
	const totals = totalsOf(report);
	return (
		<div class="min-h-screen bg-background text-foreground tabular-nums">
			<Header report={report} />
			<main class="space-y-3 px-4 py-3">
				<SummaryStrip report={report} totals={totals} />
				<Show when={verdicts.length > 0}>
					<Section
						title="Treatment Against Control"
						summary={<VerdictBadges verdicts={verdicts} />}
					>
						<VerdictTable
							rows={verdicts.map(verdict => ({
								id: `control-${verdict.role}`,
								label: roleTitle(verdict),
								verdict,
							}))}
							domain={domain}
							means="Control → Treatment"
							keyed
						/>
					</Section>
				</Show>
				{typeof pin === 'undefined' ? null : (
					<Section
						title="Against the Pin"
						aside={<PinIdentity pin={pin} />}
						summary={<PinSummary pin={pin} />}
					>
						<PinComparisonTable
							pin={pin}
							domain={domain}
							keyed={verdicts.length === 0}
						/>
					</Section>
				)}
				<Section
					title="Cases"
					flush
					aside={<CaseLegend compared={report.mode === 'full'} />}
				>
					<CaseList report={report} />
				</Section>
			</main>
		</div>
	);
}

/** What the report is: its ID, its mode, the harness that ran it, and when it started. */
function Header({ report }: { report: Report }) {
	const { id, mode, settings, startedAt, stopped } = report;
	return (
		<header class="sticky top-0 z-10 border-b bg-background/85 backdrop-blur">
			<div class="flex h-12 items-center gap-4 px-4 text-sm whitespace-nowrap">
				<h1 class="font-semibold tracking-tight">
					Report <span class="font-mono font-normal">{shortReportId(id)}</span>
				</h1>
				<span class={TONE.neutral}>{mode === 'full' ? 'Full' : 'Lite'}</span>
				<span class={`${TONE.neutral} font-mono font-normal`}>{settings.run.harness}</span>
				<time class="truncate text-muted-foreground" datetime={startedAt}>
					{formatDate(startedAt)}
				</time>
				<span class="ml-auto">
					<Popover
						id="settings"
						label="Open the settings of the run."
						class="flex h-8 items-center gap-2 rounded-md border px-3 hover:bg-muted"
						trigger={
							<>
								<span class="icon-[lucide--settings-2]" />
								Settings
							</>
						}
					>
						<SettingsTable report={report} />
					</Popover>
				</span>
			</div>
			{typeof stopped === 'undefined' ? null : (
				<div class="border-t border-amber-500/30 bg-amber-500/10 text-amber-800 dark:text-amber-300">
					<div class="flex items-center gap-2 px-4 py-2 text-sm whitespace-nowrap">
						<Icon
							class="icon-[lucide--octagon-pause]"
							label="The invocation stopped early."
						/>
						<span class="truncate">
							{stopText(stopped)} Only the runs that finished before the stop count.
						</span>
					</div>
				</div>
			)}
		</header>
	);
}

interface SectionProps {
	readonly title: string;
	/** Beside the title in both states. */
	readonly aside?: JSX.Element;
	/** Beside the title while the section is folded; the body shows it when open. */
	readonly summary?: JSX.Element;
	/** Whether the body spans the section without padding, as a list does. */
	readonly flush?: boolean;
	readonly children: JSX.Element;
}

/** A section that folds into its title and a line that summarizes it. */
function Section({ title, aside, summary, flush = false, children }: SectionProps) {
	return (
		<details open class="group/section overflow-hidden rounded-lg border bg-card">
			<summary class="flex h-12 cursor-pointer list-none items-center gap-3 px-4 text-sm whitespace-nowrap select-none hover:bg-muted/40 group-open/section:border-b">
				<span class="flex text-muted-foreground">
					<span class="icon-[lucide--chevron-right] group-open/section:hidden" />
					<span class="hidden icon-[lucide--chevron-down] group-open/section:inline-block" />
				</span>
				<h2 class="text-[15px] font-medium">{title}</h2>
				<span class="flex min-w-0 items-center gap-3">{aside}</span>
				<span class="flex min-w-0 items-center gap-3 group-open/section:hidden">
					{summary}
				</span>
			</summary>
			<div class={flush ? '' : 'p-4'}>{children}</div>
		</details>
	);
}

function stopText(stop: NonNullable<Report['stopped']>) {
	switch (stop.reason) {
		case 'interrupt':
			return 'The invocation was interrupted.';
		case 'rate_limit':
			return typeof stop.resetsAt === 'undefined'
				? 'A usage limit stopped the invocation.'
				: `A usage limit stopped the invocation. It resets ${formatDate(stop.resetsAt)}.`;
		case 'error':
			return `An error stopped the invocation: ${stop.message}`;
	}
}
