export interface OrderedStep<T> {
	readonly names: readonly string[];
	/** Absent when the Runtime has no mapping. */
	readonly matches?: readonly T[];
}

/** How the uses of an order relate. Two uses can be unordered. */
interface OrderRelation<T> {
	readonly before: (a: T, b: T) => boolean;
	/** Where a use is, such as `#3`. */
	readonly place: (use: T) => string;
}

/** The uses of a step that follow the steps before it. */
interface Reached<T> {
	readonly label: string;
	readonly uses: readonly T[];
}

/**
 * Scores 1 when every use of each step comes after a use of the step before it. Other uses may come in
 * between. A use that comes earlier or that nothing orders fails. A use that also matches an earlier step
 * is exempt. A missing Runtime mapping fails. The rationale quotes each tool name and the Runtime in
 * backticks.
 */
export function gradeOrder<T>(
	steps: readonly OrderedStep<T>[],
	runtime: string,
	{ before, place }: OrderRelation<T>,
) {
	if (steps.length === 0) return { score: 0, rationale: 'No steps specified.' };

	const labelled = steps.map(({ names, matches }, index) => ({
		tools: names.map(name => `\`${name}\``).join(' or '),
		number: index + 1,
		matches,
	}));
	const chain = labelled.map(({ tools }) => tools).join(' -> ');
	const earlier = new Set<T>();
	let previous: Reached<T> | undefined;
	for (const { tools, number, matches } of labelled) {
		const label = `step ${number} (${tools})`;

		if (typeof matches === 'undefined') {
			return { score: 0, rationale: `No tool of \`${runtime}\` is mapped for ${label}.` };
		}

		const uses: T[] = [];
		for (const use of matches) {
			if (typeof previous === 'undefined' || previous.uses.some(last => before(last, use))) {
				uses.push(use);
				continue;
			}
			if (earlier.has(use)) continue;

			const late = previous.uses.find(last => before(use, last));
			return {
				score: 0,
				rationale:
					typeof late === 'undefined'
						? `Nothing shows that ${label} at ${place(use)} came after ${previous.label}. They ran in parallel, or its agent had not received the result yet.`
						: `The tool uses must follow ${chain}. The use of ${label} at ${place(use)} came before ${previous.label} at ${place(late)}.`,
			};
		}

		if (uses.length === 0) {
			const after = typeof previous === 'undefined' ? '' : ` after ${previous.label}`;
			return {
				score: 0,
				rationale: `The tool uses must follow ${chain}. No use of ${label}${after}.`,
			};
		}
		for (const use of matches) earlier.add(use);
		previous = { label, uses };
	}

	return { score: 1, rationale: `The tool uses follow ${chain}.` };
}
