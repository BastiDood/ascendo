import type { Accessor, Setter } from 'solid-js';

interface RangeFieldProps {
	readonly label: string;
	readonly min: number;
	readonly max: number;
	readonly step: number;
	readonly value: Accessor<number>;
	readonly format: (value: number) => string;
	readonly setValue: Setter<number>;
}

export function RangeField(props: RangeFieldProps) {
	return (
		<label class="grid gap-1">
			<span class="flex justify-between">
				{props.label} <span class="font-mono">{props.format(props.value())}</span>
			</span>
			<input
				type="range"
				min={props.min}
				max={props.max}
				step={props.step}
				value={props.value()}
				onInput={({ currentTarget }) => {
					props.setValue(currentTarget.valueAsNumber);
				}}
				class="accent-foreground"
			/>
		</label>
	);
}
