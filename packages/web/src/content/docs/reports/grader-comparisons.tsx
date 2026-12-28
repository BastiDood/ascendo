import { formatChange, formatRate } from '@ascendo/format';
import { Change } from '@ascendo/ui/charts.tsx';
import { For, createSignal } from 'solid-js';
import { tv } from 'tailwind-variants';

import { RangeField } from '#features/demos/range-field.tsx';

export function PartialCredit() {
	const [credit, setCredit] = createSignal(0.75);

	return (
		<div class="not-prose @container my-4 space-y-4 rounded-lg border bg-card p-3 text-sm @sm:p-4">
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
	'w-full table-fixed text-right text-xs tabular-nums @sm:text-sm [&_th]:font-medium [&_th:first-child]:w-[29%] [&_th:first-child]:text-left [&_th:last-child]:w-[26%] [&_thead]:text-muted-foreground [&_thead_th]:pb-2 [&_tbody_tr]:h-11 [&_tbody_tr]:border-t';

const resultStyle = tv({
	base: 'text-right font-medium',
	variants: {
		passed: { true: 'text-gain', false: 'text-loss' },
	},
});

export function EffectSincePin() {
	const [baseline, setBaseline] = createSignal(3);
	const [plugin, setPlugin] = createSignal(4);

	return (
		<div class="not-prose @container my-4 space-y-4 rounded-lg border bg-card p-3 text-sm @sm:p-4">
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
				let minimum = effect >= 1 ? 'Passed' : 'Failed';
				if (without === 5) minimum = 'Unattainable';

				let retention = effect >= 2 ? 'Passed' : 'Failed';
				if (without > 3) retention = 'Unattainable';

				const requirements = [
					{ label: 'Minimum Plugin Effect of +20%', result: minimum },
					{
						label: 'Maximum Plugin Pass Rate Drop of 0%',
						result: withPlugin >= 4 ? 'Passed' : 'Failed',
					},
					{
						label: 'Maximum Plugin Effect Drop of 20%',
						result: retention,
					},
				];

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
						<dl class="space-y-2 border-t pt-3 text-xs @sm:text-sm" aria-live="polite">
							<For each={requirements}>
								{({ label, result }) => (
									<div class="grid grid-cols-[1fr_8em] gap-2">
										<dt>{label}</dt>
										<dd class={resultStyle({ passed: result === 'Passed' })}>
											{result}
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
