/** One step of an order as the tool uses of one transcript resolve it. */
export interface OrderedStep {
	/** The tool that the step names under the Runtime, or every tool that it names when the Runtime has none. */
	readonly names: readonly string[];
	/** Whether each tool use matches the step, in transcript order. Absent when the Runtime has no tool for the step. */
	readonly matches?: readonly boolean[];
}

/** A step that the Runtime has a tool for by its number and its label. */
interface ResolvedStep {
	readonly number: number;
	readonly label: string;
	readonly matches: readonly boolean[];
}

interface Placed {
	readonly number: number;
	readonly label: string;
	readonly use: number;
}

/**
 * Scores 1 when each step matches the first use after the use of the step before it. Other uses may
 * come in between. Later repeats count for nothing. A use of a step before the use of the step
 * before it fails the order. A use that also matches an earlier step is exempt. A step without
 * matches is skipped. The rationale quotes each tool name and the Runtime in backticks.
 */
export function gradeOrder(steps: readonly OrderedStep[], runtime: string) {
	const labelled = steps.map(({ names, matches }, index) => ({
		number: index + 1,
		label: names.map(name => `\`${name}\``).join(' or '),
		matches,
	}));
	const resolved = labelled.reduce<ResolvedStep[]>((found, { number, label, matches }) => {
		if (typeof matches !== 'undefined') found.push({ number, label, matches });
		return found;
	}, []);
	const skipped = labelled.reduce<string[]>((notes, { number, label, matches }) => {
		if (typeof matches === 'undefined') {
			notes.push(`Step ${number} (${label}) has no tool for \`${runtime}\`.`);
		}
		return notes;
	}, []);
	const chain = resolved.map(({ label }) => label).join(' -> ');

	let previous: Placed | undefined;
	for (const [position, { number, label, matches }] of resolved.entries()) {
		const step = `Step ${number} (${label})`;
		const after = previous?.use ?? -1;
		const reference =
			typeof previous === 'undefined'
				? ''
				: ` step ${previous.number} (${previous.label}) at #${after + 1}`;

		const early = matches.findIndex(
			(matched, use) =>
				matched &&
				use < after &&
				!resolved.slice(0, position).some(({ matches: earlier }) => earlier[use] === true),
		);
		if (early !== -1) {
			return {
				score: 0,
				rationale: `The tool uses must follow ${chain}. ${step} has use #${early + 1} before${reference}.`,
			};
		}

		const use = matches.findIndex((matched, index) => matched && index > after);
		if (use === -1) {
			const missing =
				reference === '' ? `${step} has no use.` : `${step} has no use after${reference}.`;
			return { score: 0, rationale: `The tool uses must follow ${chain}. ${missing}` };
		}

		previous = { number, label, use };
	}

	const notes = resolved.length === 0 ? skipped : [`The tool uses follow ${chain}.`, ...skipped];
	return { score: 1, rationale: notes.join(' ') };
}
