import { settleAll } from '@ascendo/adapter/settle';

import { prepareSuite, type SuiteSource } from '#suite/index.ts';
import { TemporaryDirectory } from '#temporary.ts';

import { pendingCases } from './pending.ts';

export interface ListOptions extends SuiteSource {
	readonly globs: readonly string[];
}

/** The exclusive checkout lock keeps the store stable throughout the listing. */
export async function listCases({ globs, ...source }: ListOptions) {
	await using temporary = await TemporaryDirectory.create(source.root);
	const { cases, harnesses } = await prepareSuite(source, globs, temporary.path);
	const lists = await settleAll(
		harnesses.map(async prepared => await pendingCases(source.root, prepared)),
	);
	const pending = new Set(lists.flat());
	return cases
		.values()
		.filter(({ id }) => pending.has(id))
		.map(({ id }) => id)
		.toArray();
}
