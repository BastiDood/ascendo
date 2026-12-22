import { readFile } from 'node:fs/promises';

import { AscendoError } from '@ascendo/core';
import type { Writable } from 'type-fest';

import type { TurnStart } from './chain.ts';
import { keepHistories, writeEvidence } from './evidence/index.ts';
import { listFiles, writeJson } from './files.ts';
import type { Invocation } from './invocation.ts';
import { triggersOf } from './invoked.ts';
import { launch, type Launched, type SessionJob } from './launch.ts';
import { namesMachine, withoutMachine } from './leak.ts';
import { observeSession } from './observe/index.ts';
import { locationsOf, replacingLocations, scrubbedCauses } from './paths/index.ts';
import { forEachInPool } from './pool/index.ts';
import { writeResume } from './resume.ts';
import { digestObserved, observationDigests } from './reuse.ts';
import { statusOf } from './session.ts';
import { WITHHELD, type SessionDetails, type StoredSession } from './store.ts';

/** This machine cannot start another session from the recorded turn. The chain needs another one. */
export class UnusableStartError extends Error {
	override readonly name = 'UnusableStartError';
	readonly start: TurnStart;
	/** The provider dropped the reasoning of the history. */
	readonly lost: boolean;

	constructor(start: TurnStart, lost: boolean) {
		super(`The recorded session \`${start.entry.id}\` cannot be continued.`);
		this.start = start;
		this.lost = lost;
	}
}

/** Later sessions continue a recorded turn. It must thus end without an error. */
export class TurnRecordingError extends AscendoError {
	override readonly name = 'TurnRecordingError';

	constructor(errors: readonly string[]) {
		super(`The turn failed to record: ${errors.join('; ')}`);
	}
}

/** Runs a session and stores it with everything that a later reader needs. */
export async function captureSession(invocation: Invocation, job: SessionJob) {
	const { start } = job;
	// Another session can have found the loss while this one waited for its slot.
	if (start.kind === 'turn' && start.resume.lost) throw new UnusableStartError(start, true);

	const { store, sandbox, directory, machine, names, versions } = invocation;
	const { spell, normalize, confined, credential } = sandbox.sessions;
	const id = crypto.randomUUID();
	const logs = store.logsOf(job.chain, id);
	const startedAt = Temporal.Now.instant().toString();

	return await store.add({ chain: job.chain, id }, async ({ evidence, recording }) => {
		await using resources = new AsyncDisposableStack();
		const launched = await launch(invocation, resources, { ...job, logs });
		const { cwd, home, state, plugins, worlds, agent } = launched;
		// A turn that this invocation recorded cannot start better. Its sessions count as they are.
		if (agent.outcome.lostReasoning === true && start.kind === 'turn' && !start.resume.fresh) {
			throw new UnusableStartError(start, true);
		}

		const places = [{ cwd, state }];
		if (start.kind === 'turn') places.push(...start.resume.places);

		const locations = locationsOf({ invocation: directory, cwd, home, state }, plugins, spell);
		const own = { ...machine, spell };
		const scrub = replacingLocations(locations, own);
		// A failed turn ends the session before any write starts.
		const recorded = job.kind === 'recording' ? recordedHistory(launched) : null;
		const { session, details } = describe(invocation, job, launched, {
			startedAt,
			scrub: text => withoutMachine(text, locations, own, names),
		});
		const histories = await keepHistories(logs, agent.outcome.histories, credential);
		const { databases, details: detailsFile } = await writeEvidence(
			evidence,
			{ ...agent, histories, workspace: cwd, worlds },
			// The graders read what the session wrote. Evidence that holds a name stays local instead.
			{ normalize, scrub },
		);
		await writeJson(detailsFile, details);
		if (recorded !== null) {
			const history = histories.find(({ id }) => id === recorded.history.id);
			if (typeof history === 'undefined') {
				throw new TypeError(`The session kept no history \`${recorded.history.id}\`.`);
			}
			await writeResume(recording, {
				...recorded,
				history,
				context: { invocation: directory, version: versions.run },
				places,
				workspace: cwd,
				databases,
			});
		}

		return {
			session,
			shareable: confined && isPortable(agent) && !(await holdsNames(evidence, names)),
			recorded: recorded !== null,
		};
	});
}

function recordedHistory({
	agent: {
		outcome: { totals, recording },
		session,
	},
}: Launched) {
	if (statusOf(session.errors) === 'errored') throw new TurnRecordingError(session.errors);
	if (typeof totals === 'undefined') {
		throw new TurnRecordingError(['the session ended with no result']);
	}
	if (typeof recording === 'undefined') {
		throw new TurnRecordingError(['the session never started']);
	}
	return { carried: totals, history: recording };
}

interface Description {
	readonly startedAt: string;
	readonly scrub: (text: string) => string;
}

function describe(
	{ digests, servers }: Invocation,
	{ start }: SessionJob,
	{ ddl, versions, plugins, agent: { outcome, session, changes, handlers } }: Launched,
	{ startedAt, scrub }: Description,
) {
	const observed = observeSession(plugins, outcome.observed);
	// The chain key covers every plugin and server outside the session.
	const reachable = observationDigests(
		plugins,
		start.world.values().map(({ server: { id } }) => {
			const server = servers.get(id);
			if (typeof server === 'undefined') {
				throw new TypeError(`No digest of server \`${id}\`.`);
			}
			return server;
		}),
	);
	const described: Writable<StoredSession> = {
		startedAt,
		platform: process.platform,
		versions,
		session: { ...session, errors: session.errors.map(() => WITHHELD) },
		triggers: triggersOf(outcome.invoked),
		state: Object.fromEntries(reachable),
		observed: digestObserved(observed, handlers, digests),
		...scrubbedCauses(observed, () => WITHHELD),
	};
	if (start.kind === 'turn') described.continues = start.entry.id;

	const details: Writable<SessionDetails> = {
		ddl,
		changes,
		errors: session.errors.map(error => scrub(error)),
		...scrubbedCauses(observed, scrub),
	};
	return { session: described, details };
}

/** Git reads its own files at every depth. A teammate would get only a part of such a workspace. */
function isPortable({ changes }: Pick<Launched['agent'], 'changes'>) {
	return !changes.some(({ path }) => path.split('/').some(name => isGitFile(name)));
}

function isGitFile(name: string) {
	switch (name) {
		case '.git':
		case '.gitattributes':
		case '.gitignore':
			return true;
		default:
			return false;
	}
}

/** A name can reach any file of the evidence. SQLite keeps text as it is. */
async function holdsNames(directory: string, names: ReadonlySet<string>) {
	const held: string[] = [];
	await forEachInPool(await listFiles(directory), async file => {
		if (namesMachine(await readFile(file, 'utf8'), names)) held.push(file);
	});
	return held.length > 0;
}
