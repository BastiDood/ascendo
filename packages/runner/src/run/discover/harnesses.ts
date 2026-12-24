import { AscendoError } from '@ascendo/core';
import type { Harness } from '@ascendo/core/harness';

/** Two harnesses of `+config.ts` share an ID, which names their directories and their front matter sections. */
export class DuplicateHarnessError extends AscendoError {
	override readonly name = 'DuplicateHarnessError';
	readonly harness: string;

	constructor(harness: string) {
		super(
			`\`+config.ts\` lists two harnesses with the ID \`${harness}\`. Give one of them another id, such as \`claude({ id: '${harness}-2', ... })\`.`,
		);
		this.harness = harness;
	}
}

/** A front matter names an ID outside the applicable set of Harnesses. */
export class UnknownHarnessError extends AscendoError {
	override readonly name = 'UnknownHarnessError';
	readonly owner: string;
	readonly harness: string;

	constructor(owner: string, harness: string, ids: ReadonlySet<string>) {
		super(
			`${owner} names an unknown Harness ID \`${harness}\` under \`harness\`. Use a configured ID from \`+config.ts\`: ${ids
				.values()
				.toArray()
				.map(id => `\`${id}\``)
				.join(', ')}.`,
		);
		this.owner = owner;
		this.harness = harness;
	}
}

/** Two Judge Harnesses with one ID would validate the same section with different schemas. */
export class ConflictingJudgeHarnessError extends AscendoError {
	override readonly name = 'ConflictingJudgeHarnessError';
	readonly harness: string;

	constructor(harness: string) {
		super(
			`\`+config.ts\` uses different Vote override schemas for the Judge Harness ID \`${harness}\`. Give each Judge Harness another ID or share one configuration.`,
		);
		this.harness = harness;
	}
}

export type HarnessSection = Pick<Harness, 'id' | 'overrides'>;

/** The Judge Harnesses whose sections the front matter of a Judge can hold. */
export function judgesOf(harnesses: readonly Harness[]) {
	const byId = new Map<string, HarnessSection>();
	for (const harness of harnesses) {
		const { id, voting, overrides } = harness.judge ?? harness;
		const schema = voting?.overrides ?? overrides;
		const previous = byId.getOrInsert(id, { id, overrides: schema });
		if (previous.overrides !== schema) {
			throw new ConflictingJudgeHarnessError(id);
		}
	}
	return byId.values().toArray();
}

/** Each harness ID names directories and front matter sections. No two harnesses may thus share one. */
export function checkHarnessIds(harnesses: readonly Harness[]) {
	const seen = new Set<string>();
	for (const { id } of harnesses) {
		if (seen.has(id)) throw new DuplicateHarnessError(id);
		seen.add(id);
	}
}

/** A Case runs on every configured Harness unless it selects a subset. */
export function selectHarnesses(
	owner: string,
	ids: ReadonlySet<string>,
	selection?: Iterable<string>,
) {
	if (typeof selection === 'undefined') return ids;

	const selected = new Set<string>();
	for (const id of selection) {
		if (!ids.has(id)) throw new UnknownHarnessError(owner, id, ids);
		selected.add(id);
	}
	return selected;
}
