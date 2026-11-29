import type { Harness } from '#adapter/harness.ts';
import { AscendoError } from '#errors.ts';
import { judgeOf } from '#run/settings.ts';

/** Two harnesses of `+config.ts` share an ID, which names their directories and their front matter sections. */
export class DuplicateHarnessError extends AscendoError {
	override readonly name = 'DuplicateHarnessError';
	readonly harness: string;

	constructor(harness: string) {
		super(
			`+config.ts lists two harnesses with the ID ${harness}. Give one of them another id, such as claude({ id: '${harness}-2', … }).`,
		);
		this.harness = harness;
	}
}

/** A case names a harness in `harness` that `+config.ts` does not list. */
export class UnknownHarnessError extends AscendoError {
	override readonly name = 'UnknownHarnessError';
	readonly owner: string;
	readonly harness: string;

	constructor(owner: string, harness: string) {
		super(`${owner} names the harness ${harness}, which +config.ts does not list.`);
		this.owner = owner;
		this.harness = harness;
	}
}

/** The judge harnesses of `harnesses`, each ID once, whose sections the front matter of a judge can hold. */
export function judgesOf(harnesses: readonly Harness[]) {
	const byId = new Map<string, Harness>();
	for (const harness of harnesses) {
		const judge = judgeOf(harness);
		if (!byId.has(judge.id)) byId.set(judge.id, judge);
	}
	return byId.values().toArray();
}

/** Each harness ID names directories and front matter sections, so no two harnesses may share one. */
export function checkHarnessIds(harnesses: readonly Harness[]) {
	const seen = new Set<string>();
	for (const { id } of harnesses) {
		if (seen.has(id)) throw new DuplicateHarnessError(id);
		seen.add(id);
	}
}

/** The harnesses that a case names must be harnesses of the suite. */
export function checkHarnessSet(owner: string, set: readonly string[], ids: ReadonlySet<string>) {
	const unknown = set.find(id => !ids.has(id));
	if (typeof unknown !== 'undefined') throw new UnknownHarnessError(owner, unknown);
}
