import { formatRate } from '@ascendo/format';
import type { PinInputs, Report } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { Value } from '@ascendo/ui/value.tsx';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { flatten, type Leaf } from './flatten.ts';

/** Every cell keeps the same height and inset. The rows then line up. */
const CELL = 'h-7 px-2 whitespace-nowrap';
const HEADING = cn(CELL, 'font-medium');
const LABEL = cn(CELL, 'text-muted-foreground');

interface SettingRow {
	/** The path of the setting. A dot separates the keys. */
	readonly path: string;
	readonly run: Leaf | undefined;
	readonly judge: Leaf | undefined;
}

interface SettingsProps
	extends
		Pick<Report, 'settings' | 'versions' | 'mode' | 'power' | 'sizing'>,
		Pick<PinInputs, 'plugins'> {}

/**
 * Every setting of the run and of the judge, one row each. The harness versions, the mode, the
 * concurrency, the sizing of the waves, and the digests of each plugin close the table. The section
 * on the pin shows what changed since it.
 */
export function SettingsTable({ settings, versions, mode, power, sizing, plugins }: SettingsProps) {
	const run = flatten(settings.run.settings);
	const judge = flatten(settings.judge.settings);
	const rows = new Set([...run.keys(), ...judge.keys()])
		.values()
		.toArray()
		.toSorted()
		.map(path => ({ path, run: run.get(path), judge: judge.get(path) }) satisfies SettingRow);
	return (
		<table class="text-xs">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="border-b">
					<th class={HEADING}>Setting</th>
					<th class={cn(CELL, 'w-px font-medium')}>Run</th>
					<th class={HEADING}>
						<span class="flex items-center gap-2">
							Judge
							<Show when={settings.judge.harness !== settings.run.harness}>
								<Badge class={cn(TONE_NEUTRAL, 'font-mono font-normal')}>
									{settings.judge.harness}
								</Badge>
							</Show>
						</span>
					</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border">
				<For each={rows}>
					{({ path, run, judge }) => (
						<tr>
							<td class={cn(LABEL, 'font-mono')}>{path}</td>
							<td class={CELL}>
								<Value value={run} />
							</td>
							<td class={CELL}>
								<Value value={judge} />
							</td>
						</tr>
					)}
				</For>
				<tr>
					<td class={LABEL}>Runtime</td>
					<td class={CELL}>
						<Value value={settings.run.runtime} />
					</td>
					<td class={CELL}>
						<Value value={settings.judge.runtime} />
					</td>
				</tr>
				<tr>
					<td class={LABEL}>Harness Version</td>
					<td class={CELL}>
						<Value value={versions.run} />
					</td>
					<td class={CELL}>
						<Value value={versions.judge} />
					</td>
				</tr>
				<tr>
					<td class={LABEL}>Mode</td>
					<td class={CELL} colspan={2}>
						{mode === 'full' ? 'Full' : 'Lite'}
					</td>
				</tr>
				<tr>
					<td class={LABEL}>Concurrency</td>
					<td class={CELL} colspan={2}>
						<Value value={settings.concurrency} />
					</td>
				</tr>
				<tr>
					<td class={LABEL}>Default Judge Votes</td>
					<td class={CELL} colspan={2}>
						<Value value={settings.votes} />
					</td>
				</tr>
				<tr>
					<td class={LABEL}>Power</td>
					<td class={CELL} colspan={2}>
						{formatRate(power)}
					</td>
				</tr>
				<tr>
					<td class={LABEL}>Runs per Case</td>
					<td class={CELL} colspan={2}>
						{sizing.firstWave === sizing.maxRuns
							? sizing.firstWave
							: `${sizing.firstWave} to ${sizing.maxRuns}`}
					</td>
				</tr>
				<tr>
					<td class={LABEL}>Detectable Target</td>
					<td class={CELL} colspan={2}>
						{formatRate(sizing.target)}
					</td>
				</tr>
				<For each={Object.entries(plugins)}>
					{([name, digests]) => <PluginRow name={name} digests={digests} />}
				</For>
			</tbody>
		</table>
	);
}

interface PluginRowProps {
	readonly name: string;
	readonly digests: PinInputs['plugins'][string];
}

/** A digest shows as many characters as a report ID. A hover shows all of it. */
const DIGEST_LENGTH = 8;

/** The digests of a plugin in one row. The number of its excerpts stands in place of their digests. */
function PluginRow({ name, digests: { full, surface, scope, opaque, excerpts } }: PluginRowProps) {
	const { length: count } = Object.keys(excerpts);
	return (
		<tr>
			<td class={LABEL}>
				Plugin <span class="font-mono">{name}</span>
			</td>
			<td class={CELL} colspan={2}>
				<span class="flex flex-wrap gap-2">
					<DigestPill kind="full" digest={full} />
					<DigestPill kind="surface" digest={surface} />
					<DigestPill kind="scope" digest={scope} />
					<Pill kind={<span class="font-mono">opaque</span>} tone="neutral">
						<span class="font-mono">{String(opaque)}</span>
					</Pill>
					<Pill kind={<span class="font-mono">excerpts</span>} tone="neutral">
						<span class="font-mono">{count}</span>
					</Pill>
				</span>
			</td>
		</tr>
	);
}

function DigestPill({ kind, digest }: { kind: string; digest: string }) {
	return (
		<Pill kind={<span class="font-mono">{kind}</span>} tone="neutral" title={digest}>
			<span class="font-mono">{digest.slice(0, DIGEST_LENGTH)}</span>
		</Pill>
	);
}
