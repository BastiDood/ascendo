import { locationsOf } from '@ascendo/adapter/locations';
import type { Writable } from 'type-fest';

import { writeJson } from '#files/index.ts';
import { digestObserved, observationDigests } from '#reuse/index.ts';
import { launch, type Launched, type SessionJob } from '#run/conversation/send/launch/index.ts';
import { triggersOf } from '#run/conversation/triggers.ts';
import type { Invocation } from '#run/invocation.ts';
import { Redaction } from '#run/privacy.ts';
import { statusOf } from '#session/index.ts';
import { WITHHELD, type SessionDetails, type StoredSession } from '#store/index.ts';
import { writeResume } from '#store/resume.ts';
import type { OpenMessage } from '#suite/keys.ts';

import { scrubbedCauses } from './causes.ts';
import { keepHistories, writeEvidence } from './evidence.ts';
import { SessionObserver, type Observed } from './observe/index.ts';

/** Runs a session and stores it with everything that a later reader needs. */
export async function captureSession(invocation: Invocation, job: SessionJob) {
	const {
		message,
		paths: { cwd, home, state },
	} = job;
	const { store, sandbox, directory, machine, names, versions, restore } = invocation;
	const { spell, normalize, credential } = sandbox.sessions;
	const id = crypto.randomUUID();
	const logs = store.logsOf(job.chain, id);
	const startedAt = Temporal.Now.instant().toString();

	return await store.add({ chain: job.chain, id }, async ({ evidence, resume }) => {
		await using resources = new AsyncDisposableStack();
		const launched = await launch(invocation, resources, { ...job, logs });
		const { plugins, worlds, agent } = launched;
		const places = [{ cwd, state }];
		if (message.kind === 'next') {
			places.push(...message.resume.places);
			// The next Invocation then starts a new Attempt.
			if (agent.outcome.lostReasoning === true) await message.resume.lose();
		}

		const locations = locationsOf({ invocation: directory, cwd, home, state }, spell, plugins);
		const own = { ...machine, spell };
		const redaction = new Redaction(locations, own, names);
		const isResumable = job.resumable && statusOf(agent.session.errors) !== 'errored';
		const histories = await keepHistories(logs, credential, agent.outcome.histories);
		const observer = new SessionObserver(plugins, restore);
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
		const { session, details } = describe(invocation, {
			message,
			launched,
			startedAt,
			observed: observer.finish({ ...agent.outcome, gaps }),
			scrub: redaction.scrub,
		});
		await writeJson(detailsFile, details);
		if (isResumable) {
			const { main, totals } = agent.outcome;
			const history = histories.find(({ id }) => id === main);
			if (typeof totals === 'undefined' || typeof history === 'undefined') {
				throw new TypeError('A completed Session left no history for the next message.');
			}
			await writeResume(resume, {
				carried: totals,
				history,
				context: { invocation: directory, version: versions.run },
				places,
				workspace: cwd,
				databases,
			});
		}

		return {
			session,
			hasGitFile,
			resumable: isResumable,
		};
	});
}

interface CapturedSession {
	readonly message: OpenMessage;
	readonly launched: Launched;
	readonly startedAt: string;
	readonly observed: Observed;
	readonly scrub: (text: string) => string;
}

function describe(
	{ digests, versions: { run: version } }: Invocation,
	{
		message,
		launched: {
			ddl,
			plugins,
			agent: { outcome, session, changes, handlers },
		},
		startedAt,
		observed,
		scrub,
	}: CapturedSession,
) {
	// The chain key covers every plugin and server outside the session.
	const reachable = observationDigests(
		plugins,
		message.start.world.values().map(({ server }) => server),
	);
	const described: Writable<StoredSession> = {
		startedAt,
		version,
		session: { ...session, errors: session.errors.map(() => WITHHELD) },
		triggers: triggersOf(outcome.invoked),
		state: Object.fromEntries(reachable),
		observed: digestObserved(observed, digests, handlers),
		...scrubbedCauses(observed, () => WITHHELD),
	};
	if (message.kind === 'next') described.continues = message.entry.id;

	const details: Writable<SessionDetails> = {
		ddl,
		changes,
		errors: session.errors.map(error => scrub(error)),
		...scrubbedCauses(observed, scrub),
	};
	return { session: described, details };
}
