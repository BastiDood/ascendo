import {
	turnReadings,
	type PluginReading,
	type Report,
	type ReportedRecording,
	type TurnSummary,
} from '@ascendo/reporter';

export interface TurnRow {
	readonly turn: TurnSummary;
	readonly readings: readonly PluginReading[];
	readonly recordings: readonly ReportedRecording[];
	readonly severity: number;
}

interface TurnReport extends Pick<Report, 'turns' | 'recordings'> {
	readonly pin?: Pick<NonNullable<Report['pin']>, 'turns'>;
}

/** Each Turn with what its Recordings show. Failed checks come first, then missed and unexpected Triggers. */
// oxlint-disable-next-line slopstopper/no-inferrable-return-type -- The declaration cannot name the type of a labeled Trigger.
export function turnRows({ turns, recordings, pin }: TurnReport): TurnRow[] {
	const byTurn = Map.groupBy(recordings, ({ turn }) => turn);
	const rows = turns.map(turn => {
		const own = byTurn.get(turn.id) ?? [];
		const readings = turnReadings(turn, pin).filter(({ runs }) => runs > 0);
		let severity = 2;
		if (own.some(({ checks }) => checks.some(({ result }) => result !== 'PASS'))) {
			severity = 0;
		} else if (
			readings.some(
				({ source, runs, triggers }) =>
					source === 'Current' &&
					triggers.some(({ unexpected, fired }) => unexpected || fired < runs),
			)
		) {
			severity = 1;
		}
		return { turn, readings, recordings: own, severity } satisfies TurnRow;
	});
	// The report already lists the Turns by ID. The sort is stable.
	return rows.sort(({ severity: a }, { severity: b }) => a - b);
}
