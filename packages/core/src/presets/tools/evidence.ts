import type { Promisable } from 'type-fest';

import type { GradeContext, EvidenceSource } from '#contract/grade.ts';
import type { ServerCall, ToolStep } from '#contract/trace.ts';
import type { Occurrence } from '#presets/assertion.ts';
import type { AgentSelector } from '#presets/scope.ts';

export type AgentPhase = 'requested' | 'completed';

export const TOOL_EVIDENCE: unique symbol = Symbol('tool evidence');

export interface AgentToolOccurrence<Phase extends AgentPhase = AgentPhase> extends Occurrence {
	readonly [TOOL_EVIDENCE]: AgentEvidence<Phase>;
	readonly within: (scope: AgentSelector) => AgentToolOccurrence<Phase>;
}

export interface ReceivedOccurrence extends Occurrence {
	readonly [TOOL_EVIDENCE]: ReceivedEvidence;
}

export interface AgentEvidence<Phase extends AgentPhase> {
	readonly phase: Phase;
	readonly sources: readonly EvidenceSource[];
	readonly select: (context: ToolContext, agentId?: string) => Promisable<ToolMatches<ToolStep>>;
}

export interface ReceivedEvidence {
	readonly phase: 'received';
	readonly select: (context: Pick<GradeContext, 'trace'>) => Promisable<ToolMatches<ServerCall>>;
}

type ToolContext = Pick<GradeContext, 'runtime' | 'trace'>;

export interface Matches<T> {
	readonly label: string;
	readonly confirmed: readonly T[];
	readonly possible: readonly T[];
	readonly gap?: string | undefined;
	readonly closest?: readonly string[];
}

interface MissingEvidence {
	readonly unavailable: string;
}

export type ToolMatches<T> = Matches<T> | MissingEvidence;
