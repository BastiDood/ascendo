import { formatRate } from '@ascendo/format';
import { scoreFill } from '@ascendo/ui/score.tsx';
import { createMemo, createSignal, Show } from 'solid-js';
import { cn } from 'tailwind-variants';

import { RangeField } from './range-field.tsx';

const GRADERS = [
	{ id: 'mug', label: 'Mug Refunded' },
	{ id: 'amount', label: 'Correct Amount' },
	{ id: 'tea-tin', label: 'Tea Tin Untouched' },
] as const;

interface Outcome {
	readonly label: string;
	readonly failed: (typeof GRADERS)[number]['id'] | null;
}

const WRONG_AMOUNT = { label: 'Wrong Amount', failed: 'amount' } satisfies Outcome;
const OUTCOMES = [
	{ label: 'Correct Refund', failed: null },
	WRONG_AMOUNT,
	{ label: 'Tea Tin Also Refunded', failed: 'tea-tin' },
] satisfies readonly Outcome[];

/** The weighted mean and final run score of a refund case under different grader settings. */
export function GradingCalculator() {
	const graders = GRADERS.map(({ id, label }) => {
		const [passed, setPassed] = createSignal(id !== WRONG_AMOUNT.failed);
		const [weight, setWeight] = createSignal(1);
		const [zero, setZero] = createSignal(false);
		const [propagate, setPropagate] = createSignal(false);

		return {
			id,
			label,
			passed,
			setPassed,
			weight,
			setWeight,
			zero,
			setZero,
			propagate,
			setPropagate,
		};
	});

	const result = createMemo(() => {
		let totalWeight = 0;
		let weightedTotal = 0;
		let zeroed = false;
		let blocked = false;

		for (const { passed, weight, zero, propagate } of graders) {
			const value = weight();
			totalWeight += value;

			if (passed()) {
				weightedTotal += value;
			} else {
				if (zero()) zeroed = true;
				if (propagate()) blocked = true;
			}
		}

		const mean = totalWeight === 0 ? 0 : weightedTotal / totalWeight;
		const score = zeroed ? 0 : mean;

		return (
			<div class="space-y-2">
				<dl class="grid grid-cols-3 gap-2">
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
				</dl>

				<Show when={zeroed}>
					<p class="text-muted-foreground">A failed check sets the run score to zero.</p>
				</Show>
				<Show when={blocked}>
					<p class="text-loss">
						A failed plugin check flags the case and blocks the command.
					</p>
				</Show>
			</div>
		);
	});

	return (
		<div class="not-prose @container space-y-4 rounded-lg border bg-card p-4 text-sm">
			<fieldset class="min-w-0">
				<legend class="sr-only">Refund Outcome</legend>
				<div class="flex flex-wrap gap-2">
					{OUTCOMES.map(({ label, failed }) => (
						<button
							type="button"
							class="cursor-pointer rounded-md border px-2.5 py-1 text-muted-foreground hover:border-info hover:text-info focus-visible:outline-2 focus-visible:outline-info aria-pressed:border-info aria-pressed:bg-info/10 aria-pressed:text-foreground"
							aria-pressed={
								graders.every(({ id, passed }) => passed() === (id !== failed))
									? 'true'
									: 'false'
							}
							onClick={() => {
								for (const { id, setPassed } of graders) setPassed(id !== failed);
							}}
						>
							{label}
						</button>
					))}
				</div>
			</fieldset>

			<div class="space-y-3">
				{graders.map(
					({
						label,
						passed,
						setPassed,
						weight,
						setWeight,
						zero,
						setZero,
						propagate,
						setPropagate,
					}) => (
						<fieldset class="min-w-0 border-t pt-3">
							<legend class="sr-only">{label}</legend>
							<div class="grid gap-2 @lg:grid-cols-[minmax(0,1fr)_minmax(0,2fr)] @lg:items-center @lg:gap-4">
								<p class="font-medium" aria-hidden="true">
									{label}
								</p>
								<div class="grid gap-3 @xs:grid-cols-[auto_minmax(0,1fr)] @xs:items-center">
									<div class="flex flex-wrap gap-x-3 gap-y-1">
										<label class="flex cursor-pointer items-center gap-1.5">
											<input
												type="checkbox"
												class="accent-foreground"
												checked={passed()}
												onChange={({ currentTarget }) => {
													setPassed(currentTarget.checked);
												}}
											/>
											Passed
										</label>
										<label class="flex items-center gap-1.5">
											<input
												type="checkbox"
												class="accent-foreground"
												checked={zero()}
												onChange={({ currentTarget }) => {
													setZero(currentTarget.checked);
												}}
											/>{' '}
											Zero on Failure
										</label>
										<label class="flex items-center gap-1.5">
											<input
												type="checkbox"
												class="accent-foreground"
												checked={propagate()}
												onChange={({ currentTarget }) => {
													setPropagate(currentTarget.checked);
												}}
											/>{' '}
											Propagate Failure
										</label>
									</div>
									<div class="min-w-0 [&_input]:w-full">
										<RangeField
											label="Weight"
											min={0}
											max={4}
											step={1}
											value={weight}
											format={String}
											setValue={setWeight}
										/>
									</div>
								</div>
							</div>
						</fieldset>
					),
				)}
			</div>

			<div class="rounded-md bg-muted p-3" aria-live="polite" aria-atomic="true">
				{result()}
			</div>
		</div>
	);
}
