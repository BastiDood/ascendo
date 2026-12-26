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
	const linker = new CaseLinker(builder, links);
	return links.map(link => linker.visit(link));
}

class CaseLinker<Root extends { readonly after?: never }, Link extends CaseLink<Root>, Linked> {
	readonly #byId: ReadonlyMap<string, Link>;
	readonly #builder: CaseBuilder<Link, Root, Linked>;
	readonly #built = new Map<Link, Linked>();
	/** The Cases that the current visit descends through in their order. */
	readonly #visiting = new Set<string>();

	constructor(builder: CaseBuilder<Link, Root, Linked>, links: Iterable<Link>) {
		this.#byId = new Map(Iterator.from(links).map(link => [link.id, link]));
		this.#builder = builder;
	}

	visit(link: Link): Linked {
		const known = this.#built.get(link);
		if (typeof known !== 'undefined') return known;

		const { id, start } = link;
		if (this.#visiting.has(id)) {
			const path = this.#visiting.values().toArray();
			throw new CaseCycleError([...path.slice(path.indexOf(id)), id]);
		}

		this.#visiting.add(id);
		const linked =
			typeof start.after === 'undefined'
				? this.#builder.begin(link, start)
				: this.#builder.follow(link, this.visit(this.#find(id, start.after)));
		this.#visiting.delete(id);
		this.#built.set(link, linked);
		return linked;
	}

	#find(id: string, after: string) {
		const before = this.#byId.get(after);
		if (typeof before === 'undefined') throw new CaseReferenceError(id, after);
		return before;
	}
}
