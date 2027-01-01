import type { PinInputs, Report } from '@ascendo/reporter';
import { Badge } from '@ascendo/ui/badge.tsx';
import { Pill } from '@ascendo/ui/pill.tsx';
import { TONE_NEUTRAL } from '@ascendo/ui/tone.ts';
import { Value } from '@ascendo/ui/value.tsx';
import { For, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { flatten, type Leaf } from './flatten.ts';

interface SettingRow {
	/** The path of the setting. A dot separates the keys. */
	readonly path: string;
	readonly run: Leaf | undefined;
	readonly judge: Leaf | undefined;
}

interface SettingsProps
	extends Pick<Report, 'settings' | 'versions' | 'mode'>, Pick<PinInputs, 'plugins'> {}

/**
 * Every setting of the run and of the judge, one row each. The harness versions, the mode, the
 * concurrency, the most attempts, and the digests of each plugin close the table. The section
 * on the pin shows what changed since it.
 */
export function SettingsTable({ settings, versions, mode, plugins }: SettingsProps) {
	const run = flatten(settings.run.settings);
	const judge = flatten(settings.judge.settings);
	const rows = new Set([...run.keys(), ...judge.keys()])
		.values()
		.toArray()
		.toSorted()
		.map(path => ({ path, run: run.get(path), judge: judge.get(path) }) satisfies SettingRow);
	return (
		<table class="w-full text-xs whitespace-nowrap [&_tr>*]:h-7 [&_tr>*]:px-2">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="border-b *:font-medium *:first:w-full">
					<th>Setting</th>
					<th>Run</th>
					<th>
						<span class="flex items-center gap-2">
							<Show when={settings.judge.harness !== settings.run.harness}>
								<Badge class={cn(TONE_NEUTRAL, 'font-mono font-normal')}>
									{settings.judge.harness}
								</Badge>
							</Show>
							Judge
						</span>
					</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border [&_td:first-child]:text-muted-foreground">
				<For each={rows}>
					{({ path, run, judge }) => (
						<tr>
							<td class="font-mono">{path}</td>
							<td>
								<Value value={run} />
							</td>
							<td>
								<Value value={judge} />
							</td>
						</tr>
					)}
				</For>
				<tr>
					<td>Runtime</td>
					<td>
						<Value value={settings.run.runtime} />
					</td>
					<td>
						<Value value={settings.judge.runtime} />
					</td>
				</tr>
				<tr>
					<td>Harness Version</td>
					<td>
						<Value value={versions.run} />
					</td>
					<td>
						<Value value={versions.judge} />
					</td>
				</tr>
				<tr>
					<td>Mode</td>
					<td colspan={2}>{mode === 'full' ? 'Full' : 'Lite'}</td>
				</tr>
				<tr>
					<td>Concurrency</td>
					<td colspan={2}>
						<Value value={settings.concurrency} />
					</td>
				</tr>
				<tr>
					<td>Default Judge Votes</td>
					<td colspan={2}>
						<Value value={settings.votes} />
					</td>
				</tr>
				<tr>
					<td>maxRuns</td>
					<td colspan={2}>{settings.maxRuns}</td>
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

/** The digests of a plugin in one row. The number of its dependencies stands in place of their digests. */
function PluginRow({
	name,
	digests: { full, surface, scope, opaque, dependencies },
}: PluginRowProps) {
	const { length: count } = Object.keys(dependencies);
	return (
		<tr>
			<td>
				Plugin <span class="font-mono">{name}</span>
			</td>
			<td colspan={2}>
				<span class="flex gap-2 *:shrink-0">
					<DigestPill kind="full" digest={full} />
					<DigestPill kind="surface" digest={surface} />
					<DigestPill kind="scope" digest={scope} />
					<Pill compact kind={<span class="font-mono">opaque</span>} tone="neutral">
						<span class="font-mono">{String(opaque)}</span>
					</Pill>
					<Pill compact kind={<span class="font-mono">dependencies</span>} tone="neutral">
						<span class="font-mono">{count}</span>
					</Pill>
				</span>
			</td>
		</tr>
	);
}

function DigestPill({ kind, digest }: { kind: string; digest: string }) {
	return (
		<Pill compact kind={<span class="font-mono">{kind}</span>} tone="neutral" title={digest}>
			<span class="font-mono">{digest.slice(0, DIGEST_LENGTH)}</span>
		</Pill>
	);
}
