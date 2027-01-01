import { missingVerdictText, shortReportId, staleText, type Report } from '@ascendo/reporter';
import { Timestamp } from '@ascendo/ui/date-time.island.tsx';
import { Icon } from '@ascendo/ui/icon.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { Popover, POPOVER_TITLE } from '@ascendo/ui/popover.tsx';
import type { JSX } from '@solidjs/web';
import { For, Show } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

import { CaseLegend, CaseLegendPanel, CaseList, rowsOf, type CaseData } from './cases/index.tsx';
import { hiddenConditions } from './cases/reliability.tsx';
import { SettingsTable } from './settings/index.tsx';
import { SummaryStrip } from './summary/index.tsx';
import { Prose } from './ui/prose.tsx';
import { groupsOf, VerdictBadges, VerdictTable } from './verdicts/index.tsx';
import { PinChangesButton, PinChangesPanel, PinIdentity } from './verdicts/pin.tsx';

interface ReportProps {
	readonly report: Report;
}

interface HeaderProps extends ReportProps, Pick<CaseData, 'issues'> {}
interface CasesProps extends ReportProps, Pick<CaseData, 'rows'> {}

export function Page({ report }: ReportProps) {
	const { rows, issues } = rowsOf(report);
	return (
		<div class="@container/report min-h-screen bg-background text-pretty text-foreground tabular-nums">
			<Header report={report} issues={issues} />
			<main class="space-y-2 px-3 py-2">
				<Verdicts report={report} />
				<Cases report={report} rows={rows} />
			</main>
		</div>
	);
}

/** The identity and totals of the report stay visible as the reader scrolls through cases. */
function Header({ report, issues }: HeaderProps) {
	const { id, settings, globs, stopped, stale } = report;
	return (
		<header class="@container/header sticky top-0 z-10 border-b bg-background/85 backdrop-blur">
			<div class="relative flex items-center gap-1.5 overflow-x-auto px-3 py-2 text-xs whitespace-nowrap *:shrink-0 [&>span]:max-w-none @max-4xl/header:flex-wrap @max-4xl/header:*:last:basis-full @4xl/header:gap-x-2 @4xl/header:*:last:ml-auto">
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
						<span class="font-mono font-semibold">{globs.join(', ')}</span>
					</Pill>
				</Show>
				<Popover
					id="settings"
					label="Open the settings of the run."
					class="flex hover:bg-muted"
					trigger={
						<Pill kind="Harness" tone="neutral">
							<span class="font-mono font-semibold">{settings.run.harness}</span>
							<span class="icon-[lucide--chevron-down] max-h-lh text-muted-foreground" />
						</Pill>
					}
				>
					<Settings report={report} />
				</Popover>
				<SummaryStrip report={report} issues={issues} />
			</div>
			<Show when={stopped} keyed>
				{stop => <StopNotice stop={stop} report={report} />}
			</Show>
			<Show when={missingVerdictText(report)} keyed>
				{text => (
					<Notice
						tone="negative"
						icon="icon-[lucide--triangle-alert]"
						label="No Verdict"
						title={text}
					>
						<Prose text={text} />
						<ChartCaveat report={report} />
					</Notice>
				)}
			</Show>
			<For each={stale}>
				{runs => (
					<Notice
						tone="info"
						icon="icon-[lucide--history]"
						label="Harness Version Mismatches"
					>
						<Prose
							text={`${staleText(runs, report)} Run with \`--refresh all\` to replace them.`}
						/>
					</Notice>
				)}
			</For>
		</header>
	);
}

function Settings({ report: { settings, startedAt, versions, mode, inputs } }: ReportProps) {
	return (
		<>
			<div class={cn(POPOVER_TITLE, 'flex gap-2 text-nowrap')}>
				<span class="text-muted-foreground">Started</span>
				<Timestamp value={startedAt} />
			</div>
			<SettingsTable
				settings={settings}
				versions={versions}
				mode={mode}
				plugins={inputs.plugins}
			/>
		</>
	);
}

/** Why the invocation stopped. A usage limit names when it resets in the time of the reader. */
function StopNotice({ stop, report }: StopNoticeProps) {
	const shared = { icon: 'icon-[lucide--octagon-pause]', label: 'Stopped Early' } as const;
	const rest = (
		<>
			<Prose text="This report covers only the runs that finished. Run the same command again without `--refresh` to finish the rest." />
			<ChartCaveat report={report} />
		</>
	);

	switch (stop.reason) {
		case 'interrupt':
			return (
				<Notice {...shared} tone="caution">
					You stopped Ascendo early. {rest}
				</Notice>
			);
		case 'rate_limit':
			return (
				<Notice {...shared} tone="caution">
					You reached your usage limit.{' '}
					<Show when={stop.resetsAt} keyed>
						{reset => (
							<>
								It resets <Timestamp value={reset} />.{' '}
							</>
						)}
					</Show>
					{rest}
				</Notice>
			);
		case 'error':
			return (
				<Notice {...shared} tone="negative" title={stop.message}>
					<span class="whitespace-pre-wrap @2xl/header:whitespace-pre">{`Ascendo hit an error: ${stop.message}`}</span>{' '}
					{rest}
				</Notice>
			);
	}
}

/** A line below the header that limits what the report shows. Its color tells how much. */
function Notice({ tone, icon, label, title, children }: NoticeProps) {
	return (
		<div class={notice({ tone })}>
			<div class="relative flex items-center gap-2 overflow-x-auto px-2 py-1 text-xs *:first:shrink-0 *:last:grow @max-2xl/header:items-start @max-2xl/header:wrap-anywhere @2xl/header:whitespace-nowrap">
				<Icon class={icon} label={label} />
				<span title={title}>{children}</span>
			</div>
		</div>
	);
}

/** Why a chart lacks a line that the User expects. */
function ChartCaveat({ report }: ReportProps) {
	const [condition, ...others] = hiddenConditions(report);
	if (typeof condition === 'undefined') return null;

	const names = others.length > 0 ? 'both conditions' : `the ${condition} runs`;
	return <> Until then, the pass charts leave out {names}.</>;
}

function Verdicts({ report }: ReportProps) {
	const groups = groupsOf(report);
	const { pin } = report;
	return (
		<Show when={groups.length > 0 || typeof pin !== 'undefined'}>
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
				<Show when={groups.length > 0}>
					<VerdictTable groups={groups} report={report} />
				</Show>
			</Section>
		</Show>
	);
}

function Cases({ report, rows }: CasesProps) {
	return (
		<Section title="Cases" flush aside={<CaseLegend />} detached={<CaseLegendPanel />}>
			<CaseList report={report} rows={rows} />
		</Section>
	);
}

/** A section that folds into its title and a line that summarizes it. */
function Section({ title, aside, summary, detached, flush, children }: SectionProps) {
	return (
		<>
			<details
				open
				class="group/section @container/section overflow-hidden rounded-md border bg-card"
			>
				<summary class="flex min-h-9 cursor-pointer list-none items-center gap-2 overflow-x-auto *:shrink-0 px-2 py-1 text-xs whitespace-nowrap select-none hover:bg-muted/40 border-b border-transparent group-open/section:border-border [&>span]:flex [&>span]:items-center [&>span]:gap-2 group-open/section:*:last:hidden">
					<span class="text-muted-foreground">
						<span class="icon-[lucide--chevron-right] group-open/section:hidden" />
						<span class="hidden icon-[lucide--chevron-down] group-open/section:inline-block" />
					</span>
					<h2 class="text-sm font-medium">{title}</h2>
					<span>{aside}</span>
					<span>{summary}</span>
				</summary>
				<div class={cn({ 'p-2': flush !== true })}>{children}</div>
			</details>
			{detached}
		</>
	);
}

interface StopNoticeProps extends ReportProps {
	readonly stop: NonNullable<Report['stopped']>;
}

type NoticeTone = keyof typeof notice.variants.tone;
const notice = tv({
	base: 'border-t [&_code]:whitespace-nowrap',
	variants: {
		tone: {
			/** Something failed. The User has to act. */
			negative: 'border-loss/30 bg-loss/10 text-loss',
			/** The report is incomplete. */
			caution: 'border-caution/30 bg-caution/10 text-caution',
			/** The results still count. */
			info: 'border-info/30 bg-info/10 text-info',
		},
	},
});

interface NoticeProps {
	readonly tone: NoticeTone;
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
