import type { Report } from '@ascendo/core';

import { formatRate, TONE } from '#html/client/ui/format.ts';
import { Value } from '#html/client/ui/value.tsx';

import { flatten, type Leaf } from './flatten.ts';

interface SettingRow {
	/** The path of the setting, with a dot between the keys. */
	readonly path: string;
	readonly run: Leaf | undefined;
	readonly judge: Leaf | undefined;
}

/**
 * Every setting of the run and of the judge, one row each. The harness versions, the mode, the
 * concurrency, the sizing of the waves, and the plugins close the table. The section on the pin shows what changed since it.
 */
export function SettingsTable({ report }: { report: Report }) {
	const { settings, versions } = report;
	const run = flatten(settings.run.settings);
	const judge = flatten(settings.judge.settings);
	const rows = [...new Set([...run.keys(), ...judge.keys()])]
		.toSorted()
		.map(path => ({ path, run: run.get(path), judge: judge.get(path) }) satisfies SettingRow);
	return (
		<table class="text-sm">
			<thead class="text-left text-xs text-muted-foreground">
				<tr class="border-b">
					<th class="h-10 pr-12 font-medium">Setting</th>
					<th class="h-10 pr-12 font-medium">Run</th>
					<th class="h-10 font-medium">
						<span class="flex items-center gap-2">
							Judge
							{settings.judge.harness === settings.run.harness ? null : (
								<span class={`${TONE.neutral} font-mono font-normal`}>
									{settings.judge.harness}
								</span>
							)}
						</span>
					</th>
				</tr>
			</thead>
			<tbody class="divide-y divide-border">
				{rows.map(({ path, run, judge }) => (
					<tr>
						<td class="h-10 pr-12 font-mono whitespace-nowrap text-muted-foreground">
							{path}
						</td>
						<td class="h-10 pr-3">
							<Value value={run} />
						</td>
						<td class="h-10">
							<Value value={judge} />
						</td>
					</tr>
				))}
				<tr>
					<td class="h-10 pr-12 text-muted-foreground">Harness Version</td>
					<td class="h-10 pr-3">
						<Value value={versions.run} />
					</td>
					<td class="h-10">
						<Value value={versions.judge} />
					</td>
				</tr>
				<tr>
					<td class="h-10 pr-12 text-muted-foreground">Mode</td>
					<td class="h-10" colspan={2}>
						{report.mode === 'full' ? 'Full' : 'Lite'}
					</td>
				</tr>
				<tr>
					<td class="h-10 pr-12 text-muted-foreground">Concurrency</td>
					<td class="h-10" colspan={2}>
						<Value value={settings.concurrency} />
					</td>
				</tr>
				<tr>
					<td class="h-10 pr-12 text-muted-foreground">Power</td>
					<td class="h-10" colspan={2}>
						{formatRate(report.power)}
					</td>
				</tr>
				{report.mode === 'full' ? (
					<>
						<tr>
							<td class="h-10 pr-12 text-muted-foreground">Runs per Case</td>
							<td class="h-10" colspan={2}>
								{report.sizing.firstWave} to {report.sizing.maxRuns}
							</td>
						</tr>
						<tr>
							<td class="h-10 pr-12 text-muted-foreground">Detectable Target</td>
							<td class="h-10" colspan={2}>
								{formatRate(report.sizing.target)}
							</td>
						</tr>
						{Object.entries(report.inputs.plugins).map(([name, digest]) => (
							<tr>
								<td class="h-10 pr-12 text-muted-foreground">
									Plugin <span class="font-mono">{name}</span>
								</td>
								<td class="h-10" colspan={2}>
									<Value value={digest} />
								</td>
							</tr>
						))}
					</>
				) : null}
			</tbody>
		</table>
	);
}
