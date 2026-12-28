import type { WorkspaceChange } from '@ascendo/core';
import { z } from 'zod';

import type { BlockedFacts, ReplyFacts } from '#attempts/facts.ts';
import {
	ObservedDigests,
	StoredDisclosure,
	StoredPessimization,
	type StoredChain,
} from '#reuse/index.ts';
import { SessionDescription, StoredExcerptId } from '#session/index.ts';

const Change = z.strictObject({
	path: z.string(),
	status: z.enum(['created', 'modified', 'deleted']),
}) satisfies z.ZodType<WorkspaceChange>;

/** Stands for a text that quotes a session or a grader in what every teammate gets. */
export const WITHHELD = 'This machine does not have this text.';

export type StoredSession = Readonly<z.infer<typeof StoredSession>>;
/**
 * What the reuse rule and the verdicts read of a session. It never changes. A team shares it by
 * default. `WITHHELD` replaces every quoted text.
 */
export const StoredSession = z.strictObject({
	/** An ISO instant. */
	startedAt: z.string(),
	/** The ID of the Session that answered the message before. */
	continues: z.string().exactOptional(),
	/** The harness version that ran the session. A later message of an Attempt never runs on another one. */
	version: z.string(),
	session: SessionDescription,
	/** The excerpts that fired, which the report names after the triggers of the case. */
	triggers: z.array(StoredExcerptId),
	/** The digest of each dependency that the session could have reached. */
	state: z.record(z.string(), z.string()),
	/** The dependencies that the session reached. */
	observed: ObservedDigests,
	/** Each plugin that the session observed whole. Each entry gives the reason. A call or a line of an output that caused it is its cause. */
	pessimized: z.array(StoredPessimization).readonly(),
	/** Each mention of scripts that `dangerouslyDeclaredReads` declares in the session. */
	disclosed: z.array(StoredDisclosure).readonly(),
});

export type SessionDetails = Readonly<z.infer<typeof SessionDetails>>;
/** The rest of the record. It is a part of the evidence, which can stay on this machine. */
export const SessionDetails = z.strictObject({
	/** The generated definitions of each Fake Server database. */
	ddl: z.record(z.string(), z.string().trim()),
	changes: z.array(Change),
	errors: z.array(z.string()),
	pessimized: StoredSession.shape.pessimized,
	disclosed: StoredSession.shape.disclosed,
});

export type BlockedRecord = Readonly<z.infer<typeof BlockedRecord>>;
/** It lies beside the replies to the message that the Attempt missed. */
export const BlockedRecord = z.strictObject({
	session: z.string(),
	state: StoredSession.shape.state,
	scores: z.array(z.string()).readonly(),
}) satisfies z.ZodType<BlockedFacts>;

interface EvidenceLocation {
	readonly directory: string;
}

export interface StoredEvidence extends EvidenceLocation, Pick<SessionDetails, 'ddl' | 'changes'> {}

/** The record of a session with where its parts are. It holds no text that quotes the session. */
export interface StoredRecord extends ReplyFacts {
	/** The key of its chain. */
	readonly chain: string;
	readonly directory: string;
	readonly session: StoredSession;
	/** Absent on a machine that has only the results of the session. */
	readonly evidence?: EvidenceLocation;
}

/** A session of the store with everything that this machine has of it. */
export interface StoredReply extends StoredRecord {
	readonly evidence?: StoredEvidence;
}

/** What the Store holds of one message of a conversation. */
export interface StoredMessage {
	readonly chain: StoredChain<StoredReply>;
	/** The Attempts that a Grader ended before this message. */
	readonly blocked: readonly BlockedRecord[];
}
