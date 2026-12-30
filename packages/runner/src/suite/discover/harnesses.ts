import { AscendoError } from '@ascendo/core';
import type { Harness } from '@ascendo/core/harness';

/** Two harnesses of `+config.ts` share an ID, which names their directories and their front matter sections. */
export class DuplicateHarnessError extends AscendoError {
	override readonly name = 'DuplicateHarnessError';
	readonly harness: string;

	constructor(harness: string) {
		super(
			`\`+config.ts\` lists two harnesses with the ID \`${harness}\`. Give one harness a different ID. For example, use \`claude({ id: '${harness}-2', ... })\`.`,
		);
		this.harness = harness;
	}
}

/** A front matter names an ID outside the applicable set of Harnesses. */
export class UnknownHarnessError extends AscendoError {
	override readonly name = 'UnknownHarnessError';
	readonly owner: string;
	readonly harness: string;

	constructor(owner: string, harness: string, ids: Iterable<string>) {
		super(
			`${owner} uses an unknown Harness ID \`${harness}\` under \`harness\`. Use a configured ID from \`+config.ts\`: ${Iterator.from(
				ids,
			)
				.map(id => `\`${id}\``)
				.toArray()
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
export function judgesOf(harnesses: Iterable<Harness>) {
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
export function checkHarnessIds(harnesses: Iterable<Harness>) {
	const seen = new Set<string>();
	for (const { id } of harnesses) {
		if (seen.has(id)) throw new DuplicateHarnessError(id);
		seen.add(id);
	}
}
