import { formatRate } from '@ascendo/format';
import { scoreFill } from '@ascendo/ui/score.tsx';
import { For, createMemo, createSignal } from 'solid-js';
import { cn, tv } from 'tailwind-variants';

const grade = tv({
	slots: {
		button: 'inline-flex w-16 cursor-pointer items-center justify-center gap-1 rounded-md border py-1 text-xs font-medium hover:bg-muted focus-visible:outline-2 focus-visible:outline-info',
		icon: 'size-3.5',
	},
	variants: {
		passed: {
			true: { button: 'text-gain', icon: 'icon-[lucide--check]' },
			false: { button: 'text-loss', icon: 'icon-[lucide--x]' },
		},
	},
})();

const limitStyle = tv({
	base: 'font-medium',
	variants: { blocked: { true: 'text-loss' } },
});

const GRADERS = [
	{ id: 'mug', label: 'Mug Refunded' },
	{ id: 'amount', label: 'Correct Amount' },
	{ id: 'tea-tin', label: 'Tea Tin Untouched' },
] as const;

/** The weighted mean and final run score of a refund case under different grader settings. */
export function GradingCalculator() {
	const graders = GRADERS.map(({ id, label }) => {
		const [passed, setPassed] = createSignal(id !== 'amount');
		const [weight, setWeight] = createSignal(1);
		const [zero, setZero] = createSignal(false);
		const [strict, setStrict] = createSignal<boolean>(false);

		return {
			label,
			passed,
			setPassed,
			weight,
			setWeight,
			zero,
			setZero,
			strict,
			setStrict,
		};
	});

	const result = createMemo(() => {
		let totalWeight = 0;
		let weightedTotal = 0;
		let zeroed = false;
		let blocked = false;
		for (const { passed, weight, zero, strict } of graders) {
			const value = weight();
			totalWeight += value;

			if (passed()) {
				weightedTotal += value;
			} else {
				if (zero()) zeroed = true;
				if (strict()) blocked = true;
			}
		}

		const mean = totalWeight === 0 ? 0 : weightedTotal / totalWeight;
		const score = zeroed ? 0 : mean;
		let limit = 'Off';
		if (blocked) limit = 'Blocked';
		else if (graders.some(({ strict }) => strict())) limit = 'Within Limit';

		return (
			<dl class="grid grid-cols-2 gap-2 @md:grid-cols-4">
				<div>
					<dt class="text-xs text-muted-foreground">Weighted Mean</dt>
					<dd class="font-mono">{formatRate(mean)}</dd>
				</div>
				<div>
					<dt class="text-xs text-muted-foreground">Run Score</dt>
					<dd class="font-mono">{formatRate(score)}</dd>
				</div>
				<div>
					<dt class="text-xs text-muted-foreground">Run Result</dt>
					<dd class="flex items-center gap-1.5 font-medium">
						<span class={cn('size-2.5 shrink-0 rounded-xs', scoreFill(score))} />
						{score >= 1 ? 'Pass' : 'Fail'}
					</dd>
				</div>
				<div>
					<dt class="text-xs text-muted-foreground">Failure Limit</dt>
					<dd class={limitStyle({ blocked })}>{limit}</dd>
				</div>
			</dl>
		);
	});

	return (
		<div class="not-prose @container rounded-lg border bg-card text-sm">
			<div class="px-4">
				<table class="w-full text-left @max-xl:block">
					<thead class="text-xs text-muted-foreground @max-xl:sr-only">
						<tr class="*:py-3 *:font-medium *:whitespace-nowrap">
							<th scope="col">Grader</th>
							<th scope="col" class="px-4 text-center">
								Result
							</th>
							<th scope="col">Weight</th>
							<th scope="col" class="px-4 text-center">
								Zero on Failure
							</th>
							<th scope="col" class="text-center">
								Zero Tolerance
							</th>
						</tr>
					</thead>
					<tbody class="@max-xl:block">
						<For each={graders}>
							{({
								label,
								passed,
								setPassed,
								weight,
								setWeight,
								zero,
								setZero,
								strict,
								setStrict,
							}) => (
								<tr class="border-t @xl:*:py-3 @max-xl:grid @max-xl:grid-cols-2 @max-xl:items-center @max-xl:gap-y-2 @max-xl:py-3 @max-xl:first:border-0">
									<th scope="row" class="font-medium @xl:whitespace-nowrap">
										{label}
									</th>
									<td class="text-right @xl:px-4">
										<button
											type="button"
											class={grade.button({ passed: passed() })}
											aria-label={
												passed()
													? `${label}: Pass. Mark as failed.`
													: `${label}: Fail. Mark as passed.`
											}
											onClick={() => {
												setPassed(current => !current);
											}}
										>
											<span
												aria-hidden="true"
												class={grade.icon({ passed: passed() })}
											/>
											{passed() ? 'Pass' : 'Fail'}
										</button>
									</td>
									<td class="col-span-full w-full">
										<label class="flex items-center gap-3">
											<span class="text-xs text-muted-foreground @xl:hidden">
												Weight
											</span>
											<input
												type="range"
												aria-label={`${label} weight`}
												class="min-w-0 flex-1 cursor-pointer accent-foreground"
												min={0}
												max={4}
												step={1}
												value={weight()}
												onInput={({ currentTarget }) => {
													setWeight(currentTarget.valueAsNumber);
												}}
											/>
											<span class="w-[1ch] font-mono">{weight()}</span>
										</label>
									</td>
									<td>
										<label class="flex cursor-pointer items-center gap-1.5 py-1 text-xs @xl:justify-center">
											<input
												type="checkbox"
												class="size-4 cursor-pointer accent-foreground"
												aria-label={`${label} zero on failure`}
												checked={zero()}
												onChange={({ currentTarget }) => {
													setZero(currentTarget.checked);
												}}
											/>
											<span class="@xl:hidden">Zero on Failure</span>
										</label>
									</td>
									<td>
										<label class="flex cursor-pointer items-center gap-1.5 py-1 text-xs @xl:justify-center">
											<input
												type="checkbox"
												class="size-4 cursor-pointer accent-foreground"
												aria-label={`${label} zero tolerance`}
												checked={strict()}
												onChange={({ currentTarget }) => {
													setStrict(currentTarget.checked);
												}}
											/>
											<span class="@xl:hidden">Zero Tolerance</span>
										</label>
									</td>
								</tr>
							)}
						</For>
					</tbody>
				</table>
			</div>

			<div
				class="rounded-b-lg border-t bg-muted px-4 py-3"
				aria-live="polite"
				aria-atomic="true"
			>
				{result()}
			</div>
		</div>
	);
}
