import { shortReportId, staleText, type Report } from '@ascendo/core';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { CaseLegend, CaseLegendPanel, CaseList } from './cases/index.tsx';
import { Island } from './island.tsx';
import { SettingsTable } from './settings/index.tsx';
import { SummaryStrip } from './summary/index.tsx';
import { Icon } from './ui/icon.tsx';
import { Pill } from './ui/pill.tsx';
import { Popover } from './ui/popover.tsx';
import { groupsOf, VerdictBadges, VerdictTable } from './verdicts/index.tsx';
import { PinChangesButton, PinChangesPanel, PinIdentity } from './verdicts/pin.tsx';

/**
 * Static except for its islands, which hydrate in the browser. It renders only on the server. Every
 * section starts open and folds into its title on request. The verdicts decide; the cases explain
 * them, from each role down to each attempt.
 */
export function Page({ report }: { report: Report }) {
	const groups = groupsOf(report);
	const full = report.mode === 'full' ? report : null;
	const compared = full !== null;

	const { pin } = report;
	// A folded section shows the verdicts that decide: against the baseline, or else against the pin.
	const decisive = full?.verdicts ?? pin?.plugin ?? [];
	return (
		<div class="min-h-screen bg-background text-foreground tabular-nums">
			<Header report={report} />
			<main class="space-y-3 px-4 py-3">
				<SummaryStrip report={report} />
				<Show when={groups.length > 0}>
					<Section
						title="Verdicts"
						aside={
							typeof pin === 'undefined' ? null : (
								<>
									<PinIdentity pin={pin} />
									<PinChangesButton pin={pin} />
								</>
							)
						}
						summary={<VerdictBadges verdicts={decisive} />}
						detached={typeof pin === 'undefined' ? null : <PinChangesPanel pin={pin} />}
					>
						<VerdictTable
							groups={groups}
							power={report.power}
							confidence={report.confidence}
						/>
					</Section>
				</Show>
				<Section
					title="Cases"
					flush
					aside={<CaseLegend />}
					detached={
						<CaseLegendPanel compared={compared} confidence={report.confidence} />
					}
				>
					<CaseList report={report} compared={compared} />
				</Section>
			</main>
		</div>
	);
}

/** What the report is: its ID, when it started, and the globs of a subset. The harness opens every setting of the run. */
function Header({ report }: { report: Report }) {
	const { id, settings, startedAt, globs, stopped, stale } = report;
	return (
		<header class="sticky top-0 z-10 border-b bg-background/85 backdrop-blur">
			<div class="flex h-14 items-center gap-2 px-4 text-sm">
				<h1 class="flex">
					<Pill kind="Report" tone="neutral">
						<span class="font-mono font-semibold">{shortReportId(id)}</span>
					</Pill>
				</h1>
				<Pill kind="Started" tone="neutral">
					<Island name="dateTime" props={{ value: startedAt }} />
				</Pill>
				{globs.length === 0 ? null : (
					<Pill
						kind="Globs"
						tone="caution"
						title={`Only the cases that match ${globs.join(', ')} ran.`}
					>
						<span class="max-w-96 truncate font-mono font-semibold">
							{globs.join(', ')}
						</span>
					</Pill>
				)}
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
			</div>
			{typeof stopped === 'undefined' ? null : (
				<Notice
					icon="icon-[lucide--octagon-pause]"
					label="The invocation stopped early."
					title={stopped.reason === 'error' ? stopped.message : ''}
				>
					<StopText stop={stopped} /> Only the runs that finished before the stop count.
				</Notice>
			)}
			{stale.map(runs => (
				<Notice icon="icon-[lucide--history]" label="Some runs are stale.">
					{staleText(runs, report)} A run with <span class="font-mono">--force</span>{' '}
					replaces them.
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
			<div class="flex items-center gap-2 px-4 py-2 text-sm whitespace-nowrap">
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
	 * inside the summary would fold it, and a folded section hides everything but its summary.
	 */
	readonly detached?: JSX.Element;
	/** Whether the body spans the section without padding, as a list does. */
	readonly flush?: true;
	readonly children: JSX.Element;
}

/** A section that folds into its title and a line that summarizes it. */
function Section({ title, aside, summary, detached, flush, children }: SectionProps) {
	return (
		<>
			<details open class="group/section overflow-hidden rounded-lg border bg-card">
				<summary class="flex h-12 cursor-pointer list-none items-center gap-3 px-4 text-sm whitespace-nowrap select-none hover:bg-muted/40 group-open/section:border-b">
					<span class="flex text-muted-foreground">
						<span class="icon-[lucide--chevron-right] group-open/section:hidden" />
						<span class="hidden icon-[lucide--chevron-down] group-open/section:inline-block" />
					</span>
					<h2 class="text-title font-medium">{title}</h2>
					<span class="flex min-w-0 items-center gap-3">{aside}</span>
					<span class="flex min-w-0 items-center gap-3 group-open/section:hidden">
						{summary}
					</span>
				</summary>
				<div class={flush === true ? '' : 'p-4'}>{children}</div>
			</details>
			{detached}
		</>
	);
}

/** Why the invocation stopped; a usage limit names when it resets, in the time of the reader. */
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
