import { formatChange, formatRate } from '@ascendo/format';
import { Change } from '@ascendo/ui/charts.tsx';
import { DecisionBadge } from '@ascendo/ui/grader.tsx';
import { For, createSignal } from 'solid-js';

import { RangeField } from '#features/demos/range-field.tsx';

export function PartialCredit() {
	const [credit, setCredit] = createSignal(0.75);

	return (
		<div class="not-prose @container my-4 space-y-4 overflow-x-auto rounded-lg border bg-card p-3 text-sm @sm:p-4">
			<RangeField
				label="Score on Plugin Runs 2 and 3"
				min={0}
				max={1}
				step={0.25}
				value={credit}
				setValue={setCredit}
				format={formatRate}
			/>
			{() => {
				const score = credit();
				const passes = score === 1 ? 3 : 1;

				return (
					<table class={TABLE}>
						<thead>
							<tr>
								<th>Metric</th>
								<th>Baseline</th>
								<th>Plugin</th>
								<th>Change</th>
							</tr>
						</thead>
						<tbody>
							<tr>
								<th scope="row">Mean Score</th>
								<td>{formatRate(2 / 3)}</td>
								<td>{formatRate((1 + 2 * score) / 3)}</td>
								<td>
									<Change delta={(2 * score - 1) / 3} />
								</td>
							</tr>
							<tr>
								<th scope="row">Pass Rate</th>
								<td>2/3</td>
								<td>{passes}/3</td>
								<td>
									<Change delta={(passes - 2) / 3} />
								</td>
							</tr>
						</tbody>
					</table>
				);
			}}
		</div>
	);
}

const TABLE =
	'text-right text-xs tabular-nums @sm:whitespace-nowrap @sm:text-sm [&_th]:font-medium [&_th:first-child]:text-left [&_tr>:not(:first-child)]:pl-2 @sm:[&_tr>:not(:first-child)]:pl-5 [&_thead]:text-muted-foreground [&_thead_th]:pb-2 [&_tbody_tr]:h-11 [&_tbody_tr]:border-t [&_tbody_th]:text-muted-foreground [&_tbody_td:first-of-type]:text-muted-foreground';

export function EffectSincePin() {
	const [baseline, setBaseline] = createSignal(3);
	const [plugin, setPlugin] = createSignal(4);

	return (
		<div class="not-prose @container my-4 space-y-4 overflow-x-auto rounded-lg border bg-card p-3 text-sm @sm:p-4">
			<div class="grid gap-4 @lg:grid-cols-2">
				<RangeField
					label="Baseline Passes"
					min={0}
					max={5}
					step={1}
					value={baseline}
					setValue={setBaseline}
					format={passes => `${passes}/5`}
				/>
				<RangeField
					label="Plugin Passes"
					min={0}
					max={5}
					step={1}
					value={plugin}
					setValue={setPlugin}
					format={passes => `${passes}/5`}
				/>
			</div>
			{() => {
				const without = baseline();
				const withPlugin = plugin();
				const effect = withPlugin - without;
				const requirements = [
					{ label: 'Minimum Plugin Effect of +20%', result: decision(1) },
					{
						label: 'Maximum Plugin Pass Rate Drop of 0%',
						result: withPlugin >= 4 ? 'passed' : 'failed',
					},
					{
						label: 'Maximum Plugin Effect Drop of 20%',
						result: decision(2),
					},
				] as const;

				function decision(required: number) {
					if (without + required > 5) return 'unattainable';
					return effect >= required ? 'passed' : 'failed';
				}

				return (
					<>
						<table class={TABLE}>
							<thead>
								<tr>
									<th>Pass Rate</th>
									<th>Pinned</th>
									<th>Current</th>
									<th>Change</th>
								</tr>
							</thead>
							<tbody>
								<tr>
									<th scope="row">Baseline</th>
									<td>1/5</td>
									<td>{without}/5</td>
									<td>
										<Change delta={(without - 1) / 5} />
									</td>
								</tr>
								<tr>
									<th scope="row">Plugin</th>
									<td>4/5</td>
									<td>{withPlugin}/5</td>
									<td>
										<Change delta={(withPlugin - 4) / 5} />
									</td>
								</tr>
								<tr>
									<th scope="row">Plugin Effect</th>
									<td>{formatChange(0.6)}</td>
									<td>{formatChange(effect / 5)}</td>
									<td>
										<Change delta={(effect - 3) / 5} />
									</td>
								</tr>
							</tbody>
						</table>
						<dl
							class="grid grid-cols-[max-content_1fr] gap-2 border-t pt-3 text-xs @sm:text-sm"
							aria-live="polite"
						>
							<For each={requirements}>
								{({ label, result }) => (
									<div class="col-span-full grid grid-cols-subgrid items-center">
										<dt>{label}</dt>
										<dd class="order-first">
											<DecisionBadge decision={result} />
										</dd>
									</div>
								)}
							</For>
						</dl>
					</>
				);
			}}
		</div>
	);
}
