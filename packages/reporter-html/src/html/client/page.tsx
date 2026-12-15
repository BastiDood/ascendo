import { enforcementFindings, shortReportId, staleText, type Report } from '@ascendo/core';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { CaseLegend, CaseLegendPanel, CaseList } from './cases/index.tsx';
import { Island } from './island.tsx';
import { SettingsTable } from './settings/index.tsx';
import { SummaryStrip } from './summary/index.tsx';
import { groupsOf, VerdictBadges, VerdictTable } from './verdicts/index.tsx';
import { PinChangesButton, PinChangesPanel, PinIdentity } from './verdicts/pin.tsx';

/**
 * Static except for its islands, which hydrate in the browser. It renders only on the server. Every
 * section starts open and folds into its title on request. The verdicts decide; the cases explain
 * them from each role down to each attempt.
 */
export function Page({ report }: { report: Report }) {
	const groups = groupsOf(report);
	const findings = enforcementFindings(report.cases);
	const { pin } = report;
	return (
		<div class="min-h-screen bg-background text-foreground tabular-nums">
			<Header report={report} />
			<main class="space-y-2 px-3 py-2">
				{(['failed', 'unresolved'] as const).map(kind => {
					const issues = findings[kind];
					if (issues.length === 0) return null;
					const failed = kind === 'failed';
					return (
						<Section title={failed ? 'Propagated Failures' : 'Unresolved Evidence'}>
							<ul class="space-y-1 text-sm wrap-anywhere">
								{issues.map(issue =>
									'attempt' in issue ? (
										<li>
											<strong class={failed ? 'text-loss' : 'text-caution'}>
												Plugin #{issue.attempt}
											</strong>{' '}
											<code>{issue.case}</code> / <code>{issue.grader}</code>
										</li>
									) : (
										<li>
											<code>{issue.case}</code> No completed Plugin Run
										</li>
									),
								)}
							</ul>
						</Section>
					);
				})}
				<Show when={groups.length > 0}>
					<Section
						title="Verdicts"
						aside={
							<Show when={pin} keyed>
								{pin => (
									<>
										<PinIdentity pin={pin} />
										<PinChangesButton pin={pin} />
									</>
								)}
							</Show>
						}
						summary={<VerdictBadges verdicts={report.verdicts} />}
						detached={
							<Show when={pin} keyed>
								{pin => <PinChangesPanel pin={pin} />}
							</Show>
						}
					>
						<VerdictTable
							groups={groups}
							mode={report.mode}
							power={report.power}
							confidence={report.confidence}
						/>
					</Section>
				</Show>
				<Section
					title="Cases"
					flush
					aside={<CaseLegend />}
					detached={<CaseLegendPanel confidence={report.confidence} />}
				>
					<CaseList report={report} />
				</Section>
			</main>
		</div>
	);
}

/** The identity and totals of the report stay visible as the reader scrolls through cases. */
function Header({ report }: { report: Report }) {
	const { id, settings, startedAt, globs, stopped, stale } = report;
	return (
		<header class="sticky top-0 z-10 border-b bg-background/85 backdrop-blur">
			<div class="flex flex-wrap items-center gap-x-2 gap-y-1 px-3 py-2 text-xs">
				<h1 class="flex">
					<Pill kind="Report" tone="neutral">
						<span class="font-mono font-semibold">{shortReportId(id)}</span>
					</Pill>
				</h1>
				<Pill kind="Started" tone="neutral">
					<Island name="dateTime" props={{ value: startedAt }} />
				</Pill>
				<Show when={globs.length > 0}>
					<Pill
						kind="Globs"
						tone="caution"
						title={`Only the cases that match ${globs.join(', ')} ran.`}
					>
						<span class="max-w-96 truncate font-mono font-semibold">
							{globs.join(', ')}
						</span>
					</Pill>
				</Show>
				<Popover
					id="settings"
					label="Open the settings of the run."
					class="flex hover:bg-muted"
					trigger={
						<Pill kind="Harness" tone="neutral">
							<span class="font-mono font-semibold">{settings.run.harness}</span>
							<span class="icon-[lucide--chevron-down] text-muted-foreground" />
						</Pill>
					}
				>
					<SettingsTable report={report} />
				</Popover>
				<SummaryStrip report={report} />
			</div>
			<Show when={stopped} keyed>
				{stopped => (
					<Notice
						icon="icon-[lucide--octagon-pause]"
						label="The invocation stopped early."
						title={stopped.reason === 'error' ? stopped.message : ''}
					>
						<StopText stop={stopped} /> Only the runs that finished before the stop
						count.
					</Notice>
				)}
			</Show>
			{stale.map(runs => (
				<Notice icon="icon-[lucide--history]" label="Some runs are stale.">
					{staleText(runs, report)} A run with <code>--refresh all</code> replaces them.
				</Notice>
			))}
		</header>
	);
}

interface NoticeProps {
	/** The icon class, such as `icon-[lucide--timer]`, written out so that Tailwind finds it. */
	readonly icon: string;
	/** What the icon stands for. */
	readonly label: string;
	/** What a hover adds to the text. */
	readonly title?: string;
	readonly children: JSX.Element;
}

/** A line below the header that limits what the report shows. */
function Notice({ icon, label, title, children }: NoticeProps) {
	return (
		<div class="border-t border-caution/30 bg-caution/10 text-caution">
			<div class="flex items-center gap-2 px-2 py-1 text-xs whitespace-nowrap">
				<Icon class={icon} label={label} />
				<span class="truncate" title={title}>
					{children}
				</span>
			</div>
		</div>
	);
}

interface SectionProps {
	readonly title: string;
	/** Beside the title in both states. */
	readonly aside?: JSX.Element;
	/** Beside the title while the section is folded; the body shows it when open. */
	readonly summary?: JSX.Element;
	/**
	 * Popover panels that the line of the title opens. They sit after the section: a click on a panel
	 * inside the summary would fold it. A folded section hides everything but its summary.
	 */
	readonly detached?: JSX.Element;
	/** Whether the body spans the section without padding as a list does. */
	readonly flush?: true;
	readonly children: JSX.Element;
}

/** A section that folds into its title and a line that summarizes it. */
function Section({ title, aside, summary, detached, flush, children }: SectionProps) {
	return (
		<>
			<details open class="group/section overflow-hidden rounded-md border bg-card">
				<summary class="flex min-h-9 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 text-xs whitespace-nowrap select-none hover:bg-muted/40 group-open/section:border-b">
					<span class="flex text-muted-foreground">
						<span class="icon-[lucide--chevron-right] group-open/section:hidden" />
						<span class="hidden icon-[lucide--chevron-down] group-open/section:inline-block" />
					</span>
					<h2 class="text-sm font-medium">{title}</h2>
					<span class="flex flex-wrap items-center gap-2">{aside}</span>
					<span class="flex flex-wrap items-center gap-2 group-open/section:hidden">
						{summary}
					</span>
				</summary>
				<div class={cn({ 'p-2': flush !== true })}>{children}</div>
			</details>
			{detached}
		</>
	);
}

/** Why the invocation stopped; a usage limit names when it resets in the time of the reader. */
function StopText({ stop }: { stop: NonNullable<Report['stopped']> }) {
	switch (stop.reason) {
		case 'interrupt':
			return 'The invocation was interrupted.';
		case 'rate_limit':
			return typeof stop.resetsAt === 'undefined' ? (
				'A usage limit stopped the invocation.'
			) : (
				<>
					A usage limit stopped the invocation. It resets{' '}
					<Island name="dateTime" props={{ value: stop.resetsAt }} />.
				</>
			);
		case 'error':
			return `An error stopped the invocation: ${stop.message}`;
	}
}
