import type { Trigger } from '@ascendo/core';
import type { ExcerptId, Invoked } from '@ascendo/core/harness';
import { ascending } from 'd3-array';

import { locationOf, type Dependencies } from '#plugins/index.ts';
import { compareTriggers, triggerKey } from '#score/index.ts';
import type { HarnessTrigger } from '#suite/discover/index.ts';

/** A plugin with its on-demand files and what the names of its excerpts load. */
interface NamedPlugin {
	readonly dependencies: Pick<Dependencies, 'files' | 'byExcerpt'>;
}

/**
 * The excerpts of the plugins under test that fired, each once, sorted: those that a name invoked and
 * the files that a call named.
 */
export function triggersOf(invoked: readonly Invoked[], named: Iterable<ExcerptId>) {
	const fired = invoked.values().reduce((excerpts, { excerpt }) => {
		if (typeof excerpt === 'string') excerpts.add(excerpt);
		return excerpts;
	}, new Set(named));
	return fired.values().toArray().sort(ascending);
}

/**
 * The triggers of a session as the report shows them. Each one appears once. They come in the order of
 * `compareTriggers`. Each expected trigger whose excerpt fired keeps the name that the prompt writes.
 * Each other excerpt that fired shows by the first name that the scope of its plugin gives it. A file
 * shows by its path.
 */
export function namedTriggers(
	plugins: ReadonlyMap<string, NamedPlugin>,
	fired: Iterable<ExcerptId>,
	expected: readonly HarnessTrigger[],
) {
	const named = new Map<string, Trigger>();
	for (const id of fired) {
		const matches = expected.filter(({ excerpts }) => excerpts.has(id));
		for (const { plugin, kind, name } of matches.length > 0
			? matches
			: [excerptTrigger(id, plugins)]) {
			const trigger = { plugin, kind, name } satisfies Trigger;
			named.set(triggerKey(trigger), trigger);
		}
	}
	return named.values().toArray().sort(compareTriggers);
}

/**
 * An excerpt by its first name in the scope of its plugin or a file by its path. An adapter reports an
 * excerpt only for a name of the scope. The chain key covers the scope digest. The Reach covers each
 * file that a call named. A reused session thus fired only what the current scope lists.
 */
function excerptTrigger(id: ExcerptId, plugins: ReadonlyMap<string, NamedPlugin>) {
	const { plugin, path } = locationOf(id);
	const copy = plugins.get(plugin);
	if (typeof copy !== 'undefined') {
		const { byExcerpt, files } = copy.dependencies;
		const loaded = byExcerpt.get(id);
		if (typeof loaded !== 'undefined') {
			const { kind, name } = loaded;
			return { plugin, kind, name } satisfies Trigger;
		}
		if (files.get(path) === id) return { plugin, kind: 'file', name: path } satisfies Trigger;
	}
	throw new TypeError(`No plugin scope lists the excerpt \`${id}\`.`);
}
