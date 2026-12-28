import type { AssertionResult } from '#contract/grade.ts';
import type { AgentInfo, SkillRun, Trace } from '#contract/trace.ts';

import { countResult, occurrence, type Occurrence } from './assertion.ts';
import type { Times } from './match.ts';
import {
	hasGap,
	isSelected,
	missing,
	selectAgents,
	type AgentSelector,
	type Selection,
} from './scope.ts';
import { trace } from './selection.ts';

export interface ScopedOccurrence extends Occurrence {
	readonly within: (scope: AgentSelector) => ScopedOccurrence;
}

interface Scope {
	readonly trace: Trace;
	readonly selector: AgentSelector;
	readonly selection: Selection;
}

/** Selects distinct subagents. Omitting the name includes every subagent. */
export function agent(name?: string) {
	const label = typeof name === 'undefined' ? 'Subagent' : `Agent \`${name}\``;
	return {
		used: scopedOccurrence('all', (scope, times) => {
			const { trace, selector } = scope;
			let minimum = 0;
			let maximum = 0;
			for (const child of trace.agents.values()) {
				const match = matchesChild(scope, child, name);
				if (match === false) continue;
				++maximum;
				if (match === true) ++minimum;
			}

			// Unknown agents can hide children of any selected parent.
			if (hasGap(trace, selector, 'children')) maximum = Number.POSITIVE_INFINITY;
			return countResult(label, minimum, maximum, times);
		}),
	};
}

/** A known mismatch rules out a child even when its other fields are missing. */
function matchesChild(
	scope: Scope,
	{ id, name, parentId }: Pick<AgentInfo, 'id' | 'name' | 'parentId'>,
	expected?: string,
) {
	if (id === scope.trace.main) return false;

	const parent = matchesParent(scope, parentId);
	if (typeof expected === 'undefined' || parent === false) return parent;
	return typeof name === 'undefined' ? null : name === expected && parent;
}

function matchesParent({ selection, trace: { main } }: Scope, parentId?: string) {
	if (typeof parentId === 'undefined') {
		return typeof main === 'undefined' || selection !== 'all' ? null : true;
	}

	return isSelected(selection, parentId);
}

/** Selects the uses of a skill. Without a Plugin, the name is the one the Harness reports. */
export function skill({ plugin, name }: SkillRun) {
	const qualified = typeof plugin === 'undefined' ? name : `${plugin}:${name}`;
	return {
		used: scopedOccurrence('all', ({ trace, selector, selection }, times) => {
			let count = 0;
			for (const { id, skills } of trace.agents.values()) {
				if (!isSelected(selection, id)) continue;

				for (const run of skills) {
					if (run.plugin === plugin && run.name === name) ++count;
				}
			}

			const maximum = hasGap(trace, selector) ? Number.POSITIVE_INFINITY : count;
			return countResult(`Skill \`${qualified}\``, count, maximum, times);
		}),
	};
}

function scopedOccurrence(
	selector: AgentSelector,
	evaluate: (scope: Scope, times: Times | undefined) => AssertionResult,
): ScopedOccurrence {
	return Object.assign(
		occurrence(
			({ trace }, times) => {
				const selection = selectAgents(trace, selector);
				return typeof selection === 'undefined'
					? missing(trace, selector)
					: evaluate({ trace, selector, selection }, times);
			},
			[trace],
		),
		{
			within(scope: AgentSelector) {
				return scopedOccurrence(scope, evaluate);
			},
		},
	);
}
