import type { Report } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { TriggerPills } from '#render/page/cases/triggers.tsx';
import { DisclosedIcon, PessimizedIcon } from '#render/page/cases/warnings.tsx';
import { PILL_BUTTON } from '#render/page/ui/marks.ts';

import { AssertionBadges, AssertionTable, CaseIds } from './assertions.tsx';
import { turnRows, type TurnRow } from './rows.ts';

/** The columns of the header and of every line when they fit on one line. */
const LINE =
	'col-span-full flex flex-wrap items-center gap-x-2 gap-y-1 border-b px-3.5 last:border-0 @xl/turns:px-4 @case-table/turns:px-2 @2xl/turns:grid @2xl/turns:grid-cols-subgrid';
const PILLS = 'flex flex-wrap items-center gap-1 @max-2xl/turns:empty:hidden';

/** Every Turn that a selected Case continues, one line each. The assertion column appears when a Turn has any. */
export function TurnList({ report }: { report: Report }) {
	const rows = turnRows(report);
	const checked = rows.some(({ recordings }) =>
		recordings.some(recording => isChecked(recording)),
	);
	return (
		<div class="@container/turns text-xs">
			<div
				class={cn(
					'grid gap-x-6',
					checked
						? 'grid-cols-[minmax(0,1fr)_max-content_max-content_max-content]'
						: 'grid-cols-[minmax(0,1fr)_max-content_max-content]',
				)}
			>
				<div class={cn(LINE, 'h-7 text-muted-foreground @max-2xl/turns:hidden')}>
					<span>Turn</span>
					<Show when={checked}>
						<span>Assertions</span>
					</Show>
					<span>Triggers</span>
					<span>Cases</span>
				</div>
				<For each={rows}>{row => <TurnLine row={row} checked={checked} />}</For>
			</div>
		</div>
	);
}

function TurnLine({
	row: {
		turn: { id, cases },
		readings,
		recordings,
	},
	checked,
}: {
	row: TurnRow;
	checked: boolean;
}) {
	const name = `turn-${id}`;
	const own = recordings.filter(recording => isChecked(recording));
	return (
		<section id={name} class={cn(LINE, 'min-h-9 py-1')}>
			<span class="flex min-w-0 flex-wrap items-center gap-1.5 @max-2xl/turns:basis-full">
				<code class="wrap-anywhere">{id}</code>
				<For each={recordings}>
					{recording => (
						<>
							<PessimizedIcon session={recording} />
							<DisclosedIcon session={recording} />
						</>
					)}
				</For>
			</span>
			<Show when={checked}>
				<span class={PILLS}>
					<Show when={own.length > 0}>
						<Popover
							id={`assertions-${name}`}
							label={`Turn Assertions for ${id}`}
							class={cn(PILL_BUTTON, 'min-h-7 gap-1')}
							panelClass="max-w-[calc(100dvw-1.5rem)]"
							trigger={<AssertionBadges recordings={own} />}
						>
							<AssertionTable recordings={own} />
						</Popover>
					</Show>
				</span>
			</Show>
			<span class={PILLS}>
				<TriggerPills owner={id} name={name} rows={readings} />
			</span>
			<Popover
				id={`cases-${name}`}
				label={`Cases that continue ${id}`}
				class={cn(PILL_BUTTON, 'min-h-7 justify-self-start')}
				trigger={
					<Badge class={cn(TONE_NEUTRAL, 'font-mono')} icon="icon-[lucide--git-branch]">
						{cases.length}
					</Badge>
				}
			>
				<CaseIds ids={cases} />
			</Popover>
		</section>
	);
}

function isChecked({ checks }: Report['recordings'][number]) {
	return checks.length > 0;
}
