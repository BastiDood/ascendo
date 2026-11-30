/** One vote of a judge, as `tally` of `@ascendo/core` writes it into the rationale. */
export interface Vote {
	readonly verdict: (typeof VERDICTS)[number];
	readonly rationale: string;
}

const VERDICTS = ['PASS', 'FAIL'] as const;

/** A vote starts a line with its verdict; its reason may span lines of its own. */
const VOTE = /^(?<verdict>PASS|FAIL): (?<reason>[\s\S]*)$/v;

/** The votes of a judge, in order; empty for a rationale that another grader wrote. */
export function votesOf(rationale: string) {
	const lines = rationale.split(/\n(?=(?:PASS|FAIL): )/v);
	const votes = lines.flatMap(line => {
		const match = VOTE.exec(line);
		const groups = match?.groups;
		if (typeof groups === 'undefined') return [];
		const { verdict: name, reason } = groups;
		const verdict = VERDICTS.find(candidate => candidate === name);
		return typeof verdict === 'undefined' || typeof reason === 'undefined'
			? []
			: [{ verdict, rationale: reason } satisfies Vote];
	});
	return votes.length === lines.length ? votes : [];
}
