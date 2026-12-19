export interface Match<T> {
	readonly index: number;
	readonly value: T;
}

export interface OrderedStep<T> {
	readonly names: readonly string[];
	/** Absent when the Runtime has no mapping. */
	readonly matches?: readonly Match<T>[];
}

/**
 * Scores 1 when each step matches the first use after the use of the step before it. Other uses may
 * come in between. Later repeats count for nothing. A use of a step before the use of the step
 * before it fails the order. A use that also matches an earlier step is exempt. A missing Runtime mapping fails the order. The rationale quotes each tool name and the Runtime in backticks.
 */
export function gradeOrder<T>(
	steps: readonly OrderedStep<T>[],
	runtime: string,
	verify?: (previous: T, next: T) => string | undefined,
) {
	if (steps.length === 0) return { score: 0, rationale: 'No steps specified.' };

	const resolved = steps.map(({ names, matches }, index) => ({
		number: index + 1,
		label: names.map(name => `\`${name}\``).join(' or '),
		matches,
	}));

	const chain = resolved.map(({ label }) => label).join(' -> ');
	const earlier = new Set<number>();
	let previous: { number: number; label: string; use: Match<T> } | undefined;
	for (const { number, label, matches } of resolved) {
		if (typeof matches === 'undefined') {
			return {
				score: 0,
				rationale: `Step ${number} (${label}) has no tool for \`${runtime}\`.`,
			};
		}

		const step = `Step ${number} (${label})`;
		const after = previous?.use.index ?? -1;
		const reference =
			typeof previous === 'undefined'
				? ''
				: ` step ${previous.number} (${previous.label}) at #${after + 1}`;

		const early = matches.find(({ index }) => index < after && !earlier.has(index));
		if (typeof early !== 'undefined') {
			return {
				score: 0,
				rationale: `The tool uses must follow ${chain}. ${step} has use #${early.index + 1} before${reference}.`,
			};
		}

		const use = matches.find(({ index }) => index > after);
		if (typeof use === 'undefined') {
			const missing =
				reference === '' ? `${step} has no use.` : `${step} has no use after${reference}.`;
			return { score: 0, rationale: `The tool uses must follow ${chain}. ${missing}` };
		}

		if (typeof previous !== 'undefined') {
			const issue = verify?.(previous.use.value, use.value);
			if (typeof issue === 'string') return { score: 0, rationale: issue };
		}
		for (const { index } of matches) earlier.add(index);
		previous = { number, label, use };
	}

	return { score: 1, rationale: `The tool uses follow ${chain}.` };
}
