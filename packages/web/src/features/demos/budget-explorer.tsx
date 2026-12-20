import { For, createMemo, createSignal } from 'solid-js';

import { DEFAULT_SPREAD, halfWidthOf } from './budget-precision.ts';
import { RangeField } from './range-field.tsx';

const BUDGET = 144;
const CONDITIONS = 2;
const RUNS = [3, 6, 9];

const SCALE = 0.4;
const POINTS = new Intl.NumberFormat('en', { maximumFractionDigits: 1 });

export function BudgetExplorer() {
	const [between, setBetween] = createSignal(100 * DEFAULT_SPREAD.between);
	const [within, setWithin] = createSignal(100 * DEFAULT_SPREAD.within);

	return (
		<div class="not-prose @container space-y-4 rounded-lg border bg-card p-4 text-sm">
			<div class="grid gap-3 @lg:grid-cols-2">
				<RangeField
					label="Spread Between Cases (Points)"
					min={0}
					max={50}
					step={1}
					value={between}
					format={String}
					setValue={setBetween}
				/>
				<RangeField
					label="Run-to-Run Noise (Points)"
					min={0}
					max={70}
					step={1}
					value={within}
					format={String}
					setValue={setWithin}
				/>
			</div>

			<div class="border-t pt-3">
				<p class="mb-2 text-sm font-medium">Estimated Half Width</p>
				<ul class="space-y-3">
					<For each={RUNS}>
						{runs => {
							const cases = BUDGET / (CONDITIONS * runs);
							const half = createMemo(() => {
								const spread = { between: between() / 100, within: within() / 100 };
								return halfWidthOf(spread, cases, runs);
							});

							return (
								<li class="grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1 @lg:grid-cols-[minmax(10rem,auto)_minmax(0,1fr)_6ch]">
									<span>
										{cases} cases, {runs} runs per side
									</span>
									<div
										aria-hidden="true"
										class="col-span-full row-start-2 h-2 overflow-hidden rounded-sm bg-muted @lg:col-span-1 @lg:row-auto"
									>
										<div
											class="h-full rounded-sm bg-series-1"
											style={{ width: `${(100 * half()) / SCALE}%` }}
										/>
									</div>
									<span class="whitespace-nowrap text-right font-mono tabular-nums">
										{POINTS.format(100 * half())} pts
									</span>
								</li>
							);
						}}
					</For>
				</ul>
			</div>
		</div>
	);
}
