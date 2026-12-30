import {
	conditionLabel,
	disclosureText,
	disclosureWarnings,
	pessimizationText,
	pessimizationWarnings,
	type Warning,
	type FinishedRun,
	type Report,
} from '@ascendo/reporter';

import { formatAttempts } from '#output/notation.ts';
import type { Paint } from '#output/table.ts';

import { entryLines } from './entries.ts';

/**
 * Each run with warnings of one kind: a plugin that a session observed whole, or
 * scripts whose reads it trusted. The warning lines of the run follow it. Each call and each line
 * of an output that caused the warning follows on lines of its own. A call can be long. The runs of a
 * case and a condition with the same warnings share an entry, such as `#1-3`.
 */
export function warnedLines(
	title: string,
	{ runs }: Report,
	linesOf: (messages: FinishedRun['messages'], paint: Paint) => IteratorObject<string>,
	paint: Paint,
) {
	const groups = new Map<string, { run: FinishedRun; details: string[]; attempts: number[] }>();
	for (const run of runs) {
		if (run.status === 'interrupted') continue;

		const details = linesOf(run.messages, paint).toArray();
		if (details.length === 0) continue;

		groups
			.getOrInsertComputed([run.case, run.condition, ...details].join('\n'), () => ({
				run,
				details,
				attempts: [],
			}))
			.attempts.push(run.attempt);
	}

	const entries = groups
		.values()
		.map(({ run, details, attempts }) => ({
			label: `\`${run.case}\` ${conditionLabel(run.condition)} ${formatAttempts(attempts)}`,
			details,
		}))
		.toArray();
	return entryLines(title, paint, entries);
}

export function* pessimizationLines(messages: FinishedRun['messages'], paint: Paint) {
	// Several messages can cause one warning.
	const pessimized = messages.values().flatMap(({ pessimized }) => pessimized);
	for (const warning of pessimizationWarnings(pessimized)) {
		yield paint('yellow', pessimizationText(warning));
		yield* causeLines(warning, paint);
	}
}

export function* disclosureLines(messages: FinishedRun['messages'], paint: Paint) {
	const disclosed = messages.values().flatMap(({ disclosed }) => disclosed);
	for (const warning of disclosureWarnings(disclosed)) {
		yield paint('cyan', disclosureText(warning));
		yield* causeLines(warning, paint);
	}
}

/** Each call and each line of an output that caused it. */
function* causeLines({ causes }: Pick<Warning, 'causes'>, paint: Paint) {
	for (const { kind, text } of causes) {
		for (const line of `${kind === 'call' ? 'Prompt or tool call' : 'Output line'}: ${text.trimEnd()}`.split(
			'\n',
		)) {
			yield paint('dim', line.trimEnd());
		}
	}
}
