import { roleTitle, shortReportId, staleText, type Report } from '@ascendo/reporter';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { AssertionList, AssertionBadges } from './assertions.tsx';
import { CaseLegend, CaseLegendPanel, CaseList } from './cases/index.tsx';
import { DateTime } from './date-time.tsx';
import { failedAssertions } from './failed-assertions.ts';
import { SettingsTable } from './settings/index.tsx';
import { SummaryStrip } from './summary/index.tsx';
import { groupsOf, VerdictBadges, VerdictTable } from './verdicts/index.tsx';
import { PinChangesButton, PinChangesPanel, PinIdentity } from './verdicts/pin.tsx';

interface ReportProps {
	readonly report: Report;
}

export function Page({ report }: ReportProps) {
	return (
		<div class="min-h-screen bg-background text-foreground tabular-nums">
			<Header report={report} />
			<main class="space-y-2 px-3 py-2">
				<Show when={failedAssertions(report.turnAssertions)} keyed>
					{rows => (
						<Section
							title="Turn Assertions"
							flush
							summary={<AssertionBadges rows={rows} />}
						>
							<AssertionList rows={rows} />
							<Show when={report.incompleteRoles} keyed>
								{roles => (
									<Notice
										icon="icon-[lucide--triangle-alert]"
										label="Incomplete Report"
									>
										No Verdict for{' '}
										<For each={roles}>
											{(role, index) => (
												<>
													{index() > 0 ? ' and ' : null}
													{roleTitle(role)}
												</>
											)}
										</For>
										. This report cannot be pinned.
									</Notice>
								)}
							</Show>
						</Section>
					)}
				</Show>
				<Verdicts report={report} />
				<Cases report={report} />
			</main>
		</div>
	);
}

/** The identity and totals of the report stay visible as the reader scrolls through cases. */
function Header({ report }: ReportProps) {
	const { id, settings, globs, stopped, stale } = report;
	return (
		<header class="@container/header sticky top-0 z-10 border-b bg-background/85 backdrop-blur">
			<div class="flex flex-wrap items-center gap-1 px-3 py-2 text-xs @2xl/header:gap-x-2">
				<h1 class="flex">
					<Pill kind="Report" tone="neutral">
						<span class="font-mono font-semibold">{shortReportId(id)}</span>
					</Pill>
				</h1>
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
					class="flex max-w-full hover:bg-muted"
					trigger={
						<Pill kind="Harness" tone="neutral">
							<span class="truncate font-mono font-semibold">
								{settings.run.harness}
							</span>
							<span class="icon-[lucide--chevron-down] max-h-lh text-muted-foreground" />
						</Pill>
					}
				>
					<Settings report={report} />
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
			<For each={stale}>
				{runs => (
					<Notice icon="icon-[lucide--history]" label="Harness Version Mismatches">
						{staleText(runs, report)} A run with <code>--refresh all</code> replaces
						them.
					</Notice>
				)}
			</For>
		</header>
	);
}

/** A line below the header that limits what the report shows. */
function Notice({ icon, label, title, children }: NoticeProps) {
	return (
		<div class="border-t border-caution/30 bg-caution/10 text-caution">
			<div class="flex flex-wrap items-center gap-2 px-2 py-1 text-xs @2xl/header:flex-nowrap @2xl/header:whitespace-nowrap">
				<Icon class={icon} label={label} />
				<span class="min-w-0 flex-1 wrap-anywhere @2xl/header:truncate" title={title}>
					{children}
				</span>
			</div>
		</div>
	);
}

/** Why the invocation stopped; a usage limit names when it resets in the time of the reader. */
function StopText({ stop }: { stop: NonNullable<Report['stopped']> }) {
	switch (stop.reason) {
		case 'interrupt':
			return 'The invocation was interrupted.';
		case 'rate_limit':
			return (
				<>
					A usage limit stopped the invocation.
					<Show when={stop.resetsAt} keyed>
						{reset => (
							<>
								{' '}
								It resets <DateTime value={reset} />.
							</>
						)}
					</Show>
				</>
			);
		case 'error':
			return (
				<span class="whitespace-pre-line">
					{`An error stopped the invocation: ${stop.message}`}
				</span>
			);
	}
}

function Settings({
	report: { settings, startedAt, versions, mode, power, sizing, inputs },
}: ReportProps) {
	return (
		<>
			<div class={cn(POPOVER_TITLE, 'flex flex-wrap gap-2')}>
				<span class="text-muted-foreground">Started</span>
				<DateTime value={startedAt} />
			</div>
			<SettingsTable
				settings={settings}
				versions={versions}
				mode={mode}
				power={power}
				sizing={sizing}
				plugins={inputs.plugins}
			/>
		</>
	);
}

function Verdicts({ report }: ReportProps) {
	const groups = groupsOf(report);
	const { pin } = report;
	return (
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
	);
}

function Cases({ report }: ReportProps) {
	return (
		<Section title="Cases" flush aside={<CaseLegend />} detached={<CaseLegendPanel />}>
			<CaseList report={report} />
		</Section>
	);
}

/** A section that folds into its title and a line that summarizes it. */
function Section({ title, aside, summary, detached, flush, children }: SectionProps) {
	return (
		<>
			<details open class="group/section overflow-hidden rounded-md border bg-card">
				<summary class="flex min-h-9 cursor-pointer list-none flex-wrap items-center gap-x-2 gap-y-1 px-2 py-1 text-xs whitespace-nowrap select-none hover:bg-muted/40 border-b border-transparent group-open/section:border-border">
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

interface NoticeProps {
	/** The icon class, such as `icon-[lucide--timer]`, written out so that Tailwind finds it. */
	readonly icon: string;
	/** What the icon stands for. */
	readonly label: string;
	/** What a hover adds to the text. */
	readonly title?: string;
	readonly children: JSX.Element;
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
