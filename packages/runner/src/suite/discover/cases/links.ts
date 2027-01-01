import { Memo } from '@ascendo/adapter/memo';
import { AscendoError } from '@ascendo/core';

/** A Case that continues the conversation of the one that it names. */
export interface ContinuedStart {
	readonly after: string;
}

export interface CaseLink<Root> {
	readonly id: string;
	readonly start: ContinuedStart | Root;
}

export class CaseReferenceError extends AscendoError {
	override readonly name = 'CaseReferenceError';
	readonly case: string;
	readonly reference: string;

	constructor(evalCase: string, reference: string) {
		super(`Case \`${evalCase}\` has \`after: ${reference}\`. No Case has this ID.`);
		this.case = evalCase;
		this.reference = reference;
	}
}

export class CaseCycleError extends AscendoError {
	override readonly name = 'CaseCycleError';
	readonly cases: readonly string[];

	constructor(cases: readonly string[]) {
		super(`Cases follow each other in a cycle: ${cases.map(id => `\`${id}\``).join(' -> ')}.`);
		this.cases = cases;
	}
}

interface CaseBuilder<Link, Root, Linked> {
	readonly begin: (link: Link, start: Root) => Linked;
	/** It receives the Case before this one. No caller thus resolves a reference again. */
	readonly follow: (link: Link, before: Linked) => Linked;
}

export function linkCases<
	Root extends { readonly after?: never },
	Link extends CaseLink<Root>,
	Linked,
>(builder: CaseBuilder<Link, Root, Linked>, links: readonly Link[]) {
	const byId = new Map(links.values().map(link => [link.id, link] as const));
	const visiting = new Set<string>();
	const built = new Memo(visit);
	return links.map(link => built.get(link));

	function visit(link: Link) {
		const { id, start } = link;
		if (visiting.has(id)) {
			const path = visiting.values().toArray();
			throw new CaseCycleError([...path.slice(path.indexOf(id)), id]);
		}

		visiting.add(id);
		const linked: Linked =
			typeof start.after === 'undefined'
				? builder.begin(link, start)
				: builder.follow(link, built.get(beforeOf(id, start.after)));
		visiting.delete(id);
		return linked;
	}

	function beforeOf(id: string, after: string) {
		const before = byId.get(after);
		if (typeof before === 'undefined') throw new CaseReferenceError(id, after);
		return before;
	}
}
