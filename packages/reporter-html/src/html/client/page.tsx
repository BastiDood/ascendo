import { shortReportId, type Report } from '@ascendo/core';
import type { JSX } from '@solidjs/web';
import { Show } from 'solid-js';

import { CaseLegend, CaseLegendPanel, CaseList } from './cases/index.tsx';
import { Island } from './island.tsx';
import { SettingsTable } from './settings/index.tsx';
import { SummaryStrip } from './summary/index.tsx';
import { COMPARED } from './ui/format.ts';
import { Icon } from './ui/icon.tsx';
import { Pill } from './ui/pill.tsx';
import { Popover } from './ui/popover.tsx';
import { VerdictBadges, verdictDomain, VerdictTable } from './verdicts/index.tsx';
import { PinComparisonTable, PinIdentity, PinSummary } from './verdicts/pin.tsx';

/**
 * Static except for its islands, which hydrate in the browser. It renders only on the server. Every
 * section starts open and folds into its title on request.
 */
export function Page({ report }: { report: Report }) {
	const { pin } = report;
	const full = report.mode === 'full' ? report : null;
	const compared = full !== null;
	const verdicts = full?.verdicts ?? [];
	const pinControl = full?.pin?.baseline ?? [];
	const domain = verdictDomain(
		typeof pin === 'undefined' ? verdicts : [...verdicts, ...pin.plugin, ...pinControl],
	);
	return (
		<div class="min-h-screen bg-background text-foreground tabular-nums">
			<Header report={report} />
			<main class="space-y-3 px-4 py-3">
				<SummaryStrip report={report} />
				<Show when={verdicts.length > 0}>
					<Section
						title="Treatment Against Control"
						summary={<VerdictBadges verdicts={verdicts} />}
					>
						<VerdictTable
							idPrefix="control"
							verdicts={verdicts}
							domain={domain}
							means={COMPARED}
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
							control={pinControl}
							domain={domain}
							keyed={verdicts.length === 0}
						/>
					</Section>
				)}
				<Section
					title="Cases"
					flush
					aside={<CaseLegend />}
					detached={<CaseLegendPanel compared={compared} />}
				>
					<CaseList report={report} compared={compared} />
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
			<div class="flex h-14 items-center gap-2 px-4 text-sm">
				<h1 class="flex">
					<Pill kind="Report" tone="neutral">
						<span class="font-mono font-semibold">{shortReportId(id)}</span>
					</Pill>
				</h1>
				<Pill kind="Mode" tone="neutral">
					<span class="font-semibold">{mode === 'full' ? 'Full' : 'Lite'}</span>
				</Pill>
				<Pill kind="Harness" tone="neutral">
					<span class="font-mono font-semibold">{settings.run.harness}</span>
				</Pill>
				<Pill kind="Started" tone="neutral">
					<Island name="dateTime" props={{ value: startedAt }} />
				</Pill>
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
				<div class="border-t border-caution/30 bg-caution/10 text-caution">
					<div class="flex items-center gap-2 px-4 py-2 text-sm whitespace-nowrap">
						<Icon
							class="icon-[lucide--octagon-pause]"
							label="The invocation stopped early."
						/>
						<span
							class="truncate"
							title={stopped.reason === 'error' ? stopped.message : ''}
						>
							<StopText stop={stopped} /> Only the runs that finished before the stop
							count.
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
	/**
	 * Popover panels that the line of the title opens. A click on a panel inside the summary would
	 * fold the section, so they sit after it.
	 */
	readonly detached?: JSX.Element;
	/** Whether the body spans the section without padding, as a list does. */
	readonly flush?: true;
	readonly children: JSX.Element;
}

/** A section that folds into its title and a line that summarizes it. */
function Section({ title, aside, summary, detached, flush, children }: SectionProps) {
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
			{detached}
			<div class={flush === true ? '' : 'p-4'}>{children}</div>
		</details>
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
