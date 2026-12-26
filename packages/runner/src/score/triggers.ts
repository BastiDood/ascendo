import type { Trigger } from '@ascendo/reporter';
import { ascending } from 'd3-array';

/** The order of triggers by plugin, kind, and name. */
export function compareTriggers(
	{ plugin: aPlugin, kind: aKind, name: aName }: Trigger,
	{ plugin: bPlugin, kind: bKind, name: bName }: Trigger,
) {
	const byPlugin = ascending(aPlugin, bPlugin);
	if (byPlugin !== 0) return byPlugin;

	const byKind = ascending(aKind, bKind);
	return byKind === 0 ? ascending(aName, bName) : byKind;
}

/** One key for each trigger. Only a map or a set reads it. */
export function triggerKey({ plugin, kind, name }: Trigger) {
	return JSON.stringify([plugin, kind, name]);
}
