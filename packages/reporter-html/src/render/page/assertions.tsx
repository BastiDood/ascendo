import { conditionLabel, type Report } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Popover } from '@ascendo/ui/popover.tsx';
import { UNAVAILABLE_MARK } from '@ascendo/ui/score.tsx';
import { TONE_CAUTION, TONE_NEGATIVE, TONE_NEUTRAL, TONE_POSITIVE } from '@ascendo/ui/tone.ts';
import { createMemo, For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { CRITICAL, OUTCOME_ERRORED_ICON, PILL_BUTTON } from '#render/page/ui/marks.ts';

type Rows = NonNullable<Report['turnAssertions']>;
type Check = Rows[number]['checks'][number];

const CHECK_COLUMNS =
	'grid grid-cols-1 @2xl:grid-cols-[minmax(7rem,10rem)_minmax(0,1fr)] @2xl:gap-x-2';
export function AssertionList({ rows }: { rows: Rows }) {
	const hasSkipped = rows.some(({ blocked }) => blocked.length > 0);
	const turns = Map.groupBy(rows, ({ turn }) => turn);
	return (
		<div class="@container text-xs wrap-anywhere">
			<For each={turns.entries().toArray()}>
				{([turn, records]) => (
					<details class="group/turn border-b last:border-0">
						<summary class="flex min-h-8 cursor-pointer list-none flex-wrap items-center gap-2 bg-muted/40 px-2 py-1 text-muted-foreground select-none hover:bg-muted/60">
							<span class="flex w-4 shrink-0">
								<span class="icon-[lucide--chevron-right] group-open/turn:hidden" />
								<span class="hidden icon-[lucide--chevron-down] group-open/turn:inline-block" />
							</span>
							<code class="min-w-0 font-semibold text-foreground">{turn}</code>
							<span class="flex flex-wrap gap-1.5 group-open/turn:hidden">
								<AssertionBadges rows={records} />
							</span>
						</summary>
						<div
							class={cn(
								'grid gap-x-2 border-t px-2 @2xl:gap-x-3',
								hasSkipped
									? 'grid-cols-[max-content_max-content_minmax(0,1fr)]'
									: 'grid-cols-[max-content_minmax(0,1fr)]',
							)}
						>
							<div class="col-span-full grid h-7 grid-cols-subgrid items-center text-xs whitespace-nowrap text-muted-foreground">
								<Show when={hasSkipped}>
									<span>Skipped</span>
								</Show>
								<span>Condition</span>
								<div class={CHECK_COLUMNS}>
									<span>Grader</span>
									<span class="hidden @2xl:block">Rationale</span>
								</div>
							</div>
							<For each={records}>
								{({ condition, checks, blocked }) => (
									<div class="col-span-full grid grid-cols-subgrid items-start border-t py-1">
										<Show when={blocked.length > 0}>
											<Popover
												id={`skipped-${condition}-${turn}`}
												label={`Show ${blocked.length} skipped Cases in ${conditionLabel(condition)} for ${turn}`}
												class={cn(
													PILL_BUTTON,
													'col-start-1 row-start-1 justify-self-start min-h-8.5 @2xl:min-h-7',
												)}
												trigger={
													<Badge
														class={TONE_CAUTION}
														title="Skipped Cases"
														icon="icon-[lucide--skip-forward]"
													>
														{blocked.length}
													</Badge>
												}
											>
												<SkippedCases ids={blocked} />
											</Popover>
										</Show>
										<span class="-col-start-3 row-start-1 font-medium py-2 @2xl:py-1.5">
											{conditionLabel(condition)}
										</span>
										<div class="-col-start-2 min-w-0">
											<For each={checks}>
												{check => <AssertionCheck check={check} />}
											</For>
										</div>
									</div>
								)}
							</For>
						</div>
					</details>
				)}
			</For>
		</div>
	);
}

function SkippedCases({ ids }: { ids: readonly string[] }) {
	const groups = Map.groupBy(ids, id => id.slice(0, id.lastIndexOf('/') + 1));
	return (
		<div class="text-xs wrap-anywhere">
			<For each={groups.entries().toArray()}>
				{([prefix, members]) => {
					const list = (
						<ul class="divide-y divide-border">
							<For each={members}>
								{id => (
									<li class="py-1.5 first:pt-0 last:pb-0">
										<code>{id.slice(prefix.length)}</code>
									</li>
								)}
							</For>
						</ul>
					);

					return (
						<Show when={prefix} fallback={list}>
							<details
								open={groups.size === 1}
								class="group/skipped border-b last:border-0"
							>
								<summary class="flex min-h-8 cursor-pointer list-none items-center gap-2 hover:bg-muted/40">
									<span class="icon-[lucide--chevron-right] shrink-0 text-muted-foreground group-open/skipped:rotate-90" />
									<code class="min-w-0">{prefix}</code>
									<span class="ml-auto text-muted-foreground">
										{members.length}
									</span>
								</summary>
								{list}
							</details>
						</Show>
					);
				}}
			</For>
		</div>
	);
}

/** Count each assertion once per Condition. A Case can be skipped in both Conditions. */
export function AssertionBadges({ rows }: { rows: Rows }) {
	let passed = 0;
	let failed = 0;
	let errors = 0;
	let unavailable = 0;
	const skipped = new Set<string>();
	for (const { checks, blocked } of rows) {
		for (const { result } of checks) {
			switch (result) {
				case 'PASS':
					++passed;
					break;
				case 'FAIL':
					++failed;
					break;
				case 'ERROR':
					++errors;
					break;
				case 'UNAVAILABLE':
					++unavailable;
					break;
			}
		}

		for (const id of blocked) skipped.add(id);
	}

	return (
		<>
			<Show when={passed > 0}>
				<Outcome result="PASS" count={passed} />
			</Show>
			<Show when={failed > 0}>
				<Outcome result="FAIL" count={failed} />
			</Show>
			<Show when={errors > 0}>
				<Outcome result="ERROR" count={errors} />
			</Show>
			<Show when={unavailable > 0}>
				<Outcome result="UNAVAILABLE" count={unavailable} />
			</Show>
			<Show when={skipped.size > 0}>
				<Badge
					class={TONE_CAUTION}
					title="Skipped Cases"
					icon="icon-[lucide--skip-forward]"
				>
					{skipped.size}
					<span class="sr-only">Skipped Cases</span>
				</Badge>
			</Show>
		</>
	);
}
function AssertionCheck({ check: { result, id, rationale, votes } }: { check: Check }) {
	const mixedVotes = votes?.some(({ verdict }) => verdict !== result) === true;
	return (
		<div class={cn(CHECK_COLUMNS, 'min-w-0 items-start py-2 @2xl:py-1.5 gap-y-1')}>
			<div class="flex min-w-0 flex-wrap items-center gap-1.5">
				<code>{id}</code>
				<Show when={result === 'UNAVAILABLE' || mixedVotes}>
					<Outcome result={result} />
				</Show>
			</div>
			<div class="col-span-full space-y-1 whitespace-pre-line text-muted-foreground @2xl:col-span-1">
				<For each={votes} fallback={rationale}>
					{({ verdict, rationale }) => {
						const { label } = outcomeOf(verdict);
						return (
							<p>
								<Show when={mixedVotes}>{label} &middot; </Show>
								{rationale}
							</p>
						);
					}}
				</For>
			</div>
		</div>
	);
}

function Outcome(props: { result: Check['result']; count?: number }) {
	const outcome = createMemo(() => outcomeOf(props.result));
	return (
		<Show when={outcome()} keyed>
			{({ tone, icon, label }) => (
				<Badge class={tone} title={label} icon={icon}>
					{props.count}
					<span class={typeof props.count === 'undefined' ? '' : 'sr-only'}>{label}</span>
				</Badge>
			)}
		</Show>
	);
}

function outcomeOf(result: Check['result']) {
	switch (result) {
		case 'PASS':
			return { tone: TONE_POSITIVE, icon: 'icon-[lucide--check]', label: 'Pass' };
		case 'FAIL':
			return { tone: TONE_NEGATIVE, icon: OUTCOME_ERRORED_ICON, label: 'Fail' };
		case 'ERROR':
			return { tone: TONE_NEGATIVE, icon: CRITICAL, label: 'Error' };
		case 'UNAVAILABLE':
			return { tone: TONE_NEUTRAL, icon: UNAVAILABLE_MARK, label: 'Unavailable' };
	}
}
