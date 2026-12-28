import type { Writable } from 'type-fest';

import { writeJson } from '#files/index.ts';
import { digestObserved } from '#reuse/index.ts';
import type { Launch, Launched } from '#run/conversation/send/launch/index.ts';
import { triggersOf } from '#run/conversation/triggers.ts';
import type { Privacy, Redaction } from '#run/privacy/index.ts';
import type { StartedHarness } from '#run/usage.ts';
import { statusOf } from '#session/index.ts';
import {
	WITHHELD,
	writeResume,
	type FilledSession,
	type SessionDetails,
	type StagedSession,
	type StoredReply,
	type StoredSession,
} from '#store/index.ts';

import { scrubbedCauses } from './causes.ts';
import { keepHistories, writeEvidence } from './evidence.ts';
import { SessionObserver, type Observed } from './observe/index.ts';

interface FinishedSession extends Launch {
	readonly launched: Launched;
	readonly startedAt: string;
	readonly previous: { readonly reply: Pick<StoredReply, 'id'> } | undefined;
	/** What the next message depends on. */
	readonly context: { readonly invocation: string; readonly version: string };
	/** Another message can follow. */
	readonly isFollowed: boolean;
}

/** Writes everything that a later reader needs of a Session before its home goes away. */
export async function capture(
	{
		evidence,
		resume: resumeDirectory,
		logs,
	}: Pick<StagedSession, 'evidence' | 'resume' | 'logs'>,
	{ sessions: { normalize, credential } }: Pick<StartedHarness, 'sessions'>,
	privacy: Pick<Privacy, 'redaction' | 'restore'>,
	finished: FinishedSession,
): Promise<FilledSession> {
	const {
		launched: { agent, worlds },
		plugins,
		paths,
		resume,
		context,
		isFollowed,
	} = finished;
	const { cwd, state } = paths;
	const redaction = privacy.redaction(paths, plugins);
	const histories = await keepHistories(logs, credential, agent.outcome.histories);
	const observer = new SessionObserver(plugins, privacy.restore);
	const {
		databases,
		details: detailsFile,
		gaps,
		hasGitFile,
	} = await writeEvidence(
		evidence,
		{ ...agent, histories, workspace: cwd, worlds },
		// A reader gets the directories and the names back.
		{ normalize, redaction, observe: record => observer.add(record) },
	);
	const { session, details } = describe(
		finished,
		observer.finish({ ...agent.outcome, gaps }),
		redaction,
	);
	await writeJson(detailsFile, details);

	const resumable = isFollowed && statusOf(agent.session.errors) !== 'errored';
	if (resumable) {
		const { main, totals } = agent.outcome;
		const history = histories.find(({ id }) => id === main);
		if (typeof totals === 'undefined' || typeof history === 'undefined') {
			throw new TypeError('A completed Session left no history for the next message.');
		}

		const places = [{ cwd, state }];
		if (typeof resume !== 'undefined') places.push(...resume.places);
		await writeResume(resumeDirectory, {
			carried: totals,
			history,
			context,
			places,
			workspace: cwd,
			databases,
		});
	}
	return { session, hasGitFile, resumable };
}

function describe(
	{
		conversation: { digests },
		launched: {
			ddl,
			agent: { outcome, session, changes, handlers },
		},
		startedAt,
		previous,
		context: { version },
	}: Pick<FinishedSession, 'conversation' | 'launched' | 'startedAt' | 'previous' | 'context'>,
	observed: Observed,
	{ scrub, rescrub }: Pick<Redaction, 'scrub' | 'rescrub'>,
) {
	const described: Writable<StoredSession> = {
		startedAt,
		version,
		session: { ...session, errors: session.errors.map(() => WITHHELD) },
		triggers: triggersOf(outcome.invoked, observed.named),
		// The chain key covers every plugin and server outside the session.
		state: Object.fromEntries(digests),
		observed: digestObserved(observed, digests, handlers),
		...scrubbedCauses(observed, () => WITHHELD),
	};
	if (typeof previous !== 'undefined') described.continues = previous.reply.id;

	const details: Writable<SessionDetails> = {
		ddl,
		changes,
		errors: session.errors.map(error => scrub(error)),
		// Each cause quotes a record that is already encoded.
		...scrubbedCauses(observed, rescrub),
	};
	return { session: described, details };
}
