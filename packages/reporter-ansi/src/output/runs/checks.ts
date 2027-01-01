import { formatRate, formatScore } from '@ascendo/format';
import {
	creditOf,
	conditionLabel,
	isPrerequisiteRun,
	lastMessage,
	type AnsweredMessage,
	type FinishedRun,
	type Report,
	type RunRecord,
	type PrerequisiteGroup,
	type PrerequisiteRun,
	triggerName,
	voteErrorText,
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
				if (run.condition !== condition || isPrerequisiteRun(run)) continue;

				const details = detailLines(run, wanted, role === 'target', flagged);
				if (typeof details === 'undefined') continue;

				const score = scoreCell(run);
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

/** Name each originating Case once per Condition and outcome. Keep the Attempts with their reasons. */
export function prerequisiteLines(groups: readonly PrerequisiteGroup[], paint: Paint) {
	const entries: Entry[] = [];
	for (const { case: owner, condition, status, cases, graders, runs } of groups) {
		const reasons = new Map<string, Map<string, number[]>>();
		const descriptions = new Map<string, string>();
		for (const [id, dependents] of cases) {
			for (const run of dependents) {
				const origin = run.status === 'interrupted' ? run.prerequisite : lastMessage(run);

				const text = descriptions.getOrInsertComputed(origin.id, () =>
					failingGraderLines(origin.checks).join('\n'),
				);
				const matching = reasons.getOrInsertComputed(
					text,
					() => new Map<string, number[]>(),
				);
				matching.getOrInsertComputed(id, () => []).push(run.attempt);
			}
		}

		const details: string[] = [];
		for (const [reason, affected] of reasons) {
			details.push(
				affected
					.entries()
					.map(
						([id, attempts]) =>
							`\`${id}\` ${formatAttempts(attempts.sort((a, b) => a - b))}`,
					)
					.toArray()
					.join(', '),
			);
			if (reason !== '') details.push(...reason.split('\n'));
		}

		const names = graders.map(id => `\`${id}\``).join(', ');
		const [outcome, tone] =
			status === 'blocked'
				? (['Blocked', 'red'] as const)
				: (['Unscored (Unavailable)', 'yellow'] as const);
		entries.push({
			label: `${conditionLabel(condition)} \`${owner}\`  ${names}`,
			score: {
				text: `${outcome}: ${cases.size} ${cases.size === 1 ? 'Case' : 'Cases'}, ${runs} ${runs === 1 ? 'Run' : 'Runs'}`,
				format: condition === 'baseline' ? 'dim' : tone,
			},
			details,
		});
	}
	return entryLines('Blocking Graders', paint, entries);
}

type IndependentRun = Exclude<RunRecord, PrerequisiteRun>;

function scoreCell(run: IndependentRun) {
	switch (run.status) {
		case 'interrupted':
			return run.reason === 'vote-error'
				? ({ text: 'Vote Error', format: 'red' } satisfies Cell)
				: ({ text: 'Interrupted', format: 'yellow' } satisfies Cell);
		case 'errored':
			return { text: 'Errored', format: 'red' } satisfies Cell;
		case 'completed':
			if (typeof run.scoreUpper !== 'undefined') {
				return { text: formatScore(run.score, run.scoreUpper) };
			}
			return run.score === 1
				? { text: formatRate(run.score) }
				: ({ text: formatRate(run.score), format: 'red' } satisfies Cell);
	}
}

/** The failing graders with their rationales, the expected triggers that did not fire, and the session errors. */
function detailLines(
	run: IndependentRun,
	expected: readonly string[],
	target: boolean,
	flagged: ReadonlySet<number>,
) {
	switch (run.status) {
		case 'interrupted':
			return run.reason === 'vote-error' ? [voteErrorText(run.voteError)] : [];
		case 'errored': {
			const message = lastMessage(run);
			return [
				...message.session.errors.map(
					error => `Session Error at \`${message.case}\`: ${error}`,
				),
				...failingGraderLines(run.graders),
			];
		}
		case 'completed': {
			const missed = run.condition === 'plugin' && flagged.has(run.attempt);
			const baseline = target && run.condition === 'baseline';
			const { triggers } = lastMessage(run);
			const silent = expected.length === 0 ? expected : silentOf(triggers, expected);
			const clean = !missed && run.score === 1 && silent.length === 0;
			if ((baseline || clean) && !run.graders.some(grade => creditOf(grade) === null)) return;
			return [
				...failingGraderLines(run.graders),
				...silent.map(name => `\`${name}\` did not fire.`),
			];
		}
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
