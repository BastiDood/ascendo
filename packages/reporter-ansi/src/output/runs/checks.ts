import { formatRate } from '@ascendo/format';
import {
	creditOf,
	lastMessage,
	type AnsweredMessage,
	type FinishedRun,
	type Report,
	type RunRecord,
	triggerName,
	unavailableChecks,
} from '@ascendo/reporter';

import { UNAVAILABLE, formatAttempts } from '#output/notation.ts';
import type { Cell, Paint } from '#output/table.ts';

import { type Entry, entryLines } from './entries.ts';

/**
 * The Runs that failed, exceeded a failure limit, or missed an expected Trigger together with their failing graders. The
 * baseline condition of a target is meant to fail. Only the baseline runs of a canary count. Runs
 * with the same outcome share an entry, such as `#1-3`.
 */
export function checkLines(
	cases: Report['cases'],
	byCase: ReadonlyMap<string, Report['runs']>,
	paint: Paint,
) {
	const entries: Entry[] = [];
	for (const { id, role, triggers, enforcement } of cases) {
		const caseRuns = byCase.get(id);
		if (typeof caseRuns === 'undefined') continue;

		const flagged = new Set(enforcement.failed.values().flatMap(({ misses }) => misses));
		const expected = triggers.expected.map(trigger => triggerName(trigger));
		for (const condition of ['baseline', 'plugin'] as const) {
			// Only the plugin condition can fire a trigger of the plugin.
			const wanted = condition === 'plugin' ? expected : [];
			// Runs with the same outcome share an entry.
			const outcomes = new Map<
				string,
				{ score: Cell; details: string[]; attempts: number[] }
			>();
			for (const run of caseRuns) {
				if (run.condition !== condition) continue;

				const { length: unavailable } = unavailableChecks(run);
				if (role === 'target' && condition === 'baseline' && unavailable === 0) continue;

				const missed = condition === 'plugin' && flagged.has(run.attempt);
				if (unavailable === 0 && !missed && isClean(run, wanted)) continue;

				const score = scoreCell(run);
				const details = detailLines(run, wanted);
				outcomes
					.getOrInsertComputed([run.status, score.text, ...details].join('\n'), () => ({
						score,
						details,
						attempts: [],
					}))
					.attempts.push(run.attempt);
			}

			for (const { score, details, attempts } of outcomes.values()) {
				entries.push({
					label: `\`${id}\` ${condition} ${formatAttempts(attempts)}`,
					score,
					details,
				});
			}
		}
	}

	return entryLines('Runs to Check', paint, entries);
}

function isClean(run: RunRecord, expected: readonly string[]) {
	switch (run.status) {
		case 'interrupted':
		case 'blocked':
		case 'errored':
			return false;
		case 'completed': {
			const { triggers } = lastMessage(run);
			const silent = silentOf(triggers, expected);
			return run.score === 1 && silent.length === 0;
		}
	}
}

function scoreCell(run: RunRecord) {
	switch (run.status) {
		case 'interrupted':
			return { text: 'Interrupted', format: 'yellow' } satisfies Cell;
		case 'errored':
			return { text: 'Errored', format: 'red' } satisfies Cell;
		case 'blocked':
			return { text: 'Blocked', format: 'red' } satisfies Cell;
		case 'completed':
			return run.score === 1
				? { text: formatRate(run.score) }
				: ({ text: formatRate(run.score), format: 'red' } satisfies Cell);
	}
}

/** The failing graders with their rationales, the expected triggers that did not fire, and the session errors. */
function detailLines(run: RunRecord, expected: readonly string[]) {
	if (run.status === 'interrupted') return [];

	const message = lastMessage(run);
	switch (run.status) {
		case 'blocked':
			return [`At \`${message.case}\``, ...failingGraderLines(message.checks)];
		case 'errored':
			return [
				...message.session.errors.map(
					error => `Session Error at \`${message.case}\`: ${error}`,
				),
				...failingGraderLines(run.graders),
			];
		case 'completed':
			return [
				...failingGraderLines(run.graders),
				...silentOf(message.triggers, expected).map(name => `\`${name}\`: Did Not Fire`),
			];
	}
}

/** A judge has one line per vote. Its later lines indent under the first. */
function failingGraderLines(graders: FinishedRun['graders']) {
	const lines: string[] = [];
	for (const outcome of graders) {
		const credit = creditOf(outcome);
		if (credit === 1) continue;

		const status = credit === null ? UNAVAILABLE : formatRate(credit);
		const label = `\`${outcome.id}\` ${status}  `;
		const indent = ' '.repeat(label.length);
		for (const [index, line] of reasonLines(outcome).entries()) {
			lines.push(index === 0 ? `${label}${line}`.trimEnd() : `${indent}${line}`);
		}
	}
	return lines;
}

/** The lines that explain a score: one or more for each vote of a judge, or those of a rationale. */
function reasonLines(outcome: FinishedRun['graders'][number]) {
	switch (outcome.kind) {
		case 'assertion':
		case 'metric':
		case 'blocked':
			return outcome.rationale.split('\n');
		case 'judge':
			return outcome.votes.flatMap(({ value, rationale }) => {
				let label = 'Unavailable';
				if (value !== null) label = value ? 'Pass' : 'Fail';
				return `${label}: ${rationale}`.split('\n');
			});
	}
}

/** The expected triggers that did not fire in a run. */
function silentOf(triggers: AnsweredMessage['triggers'], expected: readonly string[]) {
	const fired = new Set(triggers.values().map(trigger => triggerName(trigger)));
	return expected.filter(name => !fired.has(name));
}
