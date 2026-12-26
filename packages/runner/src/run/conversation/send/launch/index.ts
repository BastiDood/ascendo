import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import type { Writable } from 'type-fest';

import type { SessionPaths } from '#run/conversation/homes.ts';
import type { ObservedCopy } from '#run/conversation/send/capture/observe/index.ts';
import type { StartStates } from '#run/conversation/starts.ts';
import type { StartedHarness } from '#run/usage.ts';
import type { OpenServer } from '#servers/index.ts';
import { readDatabase } from '#snapshots/index.ts';
import type { ResumeData } from '#store/index.ts';
import type { PlannedConversation, PlannedMessage } from '#suite/index.ts';

import { runAgent, type AgentResult, type AgentRun } from './agent.ts';
import { prepareHome } from './workspace.ts';

/** One Session of an Attempt. It answers one message. */
export interface Launch {
	readonly conversation: PlannedConversation;
	readonly message: PlannedMessage;
	/** Those that the Condition loads. */
	readonly plugins: readonly ObservedCopy[];
	/** The private directories of the Session. */
	readonly paths: SessionPaths;
	/** The directory of the raw logs. */
	readonly logs: string;
	readonly signal: AbortSignal;
	/** Absent for the first message. */
	readonly resume?: ResumeData;
}

export interface Launched {
	readonly worlds: readonly OpenServer[];
	readonly ddl: Record<string, string>;
	readonly agent: AgentResult;
}

/** Runs the Session from the start of its message. The caller disposes the home and the databases. */
export async function launch(
	disposables: AsyncDisposableStack,
	agent: StartedHarness,
	starts: StartStates,
	{
		conversation: {
			start,
			messages: [root],
		},
		message,
		plugins,
		paths,
		logs,
		signal,
		resume,
	}: Launch,
): Promise<Launched> {
	const workspace =
		typeof resume === 'undefined' ? await starts.workspace(start) : await resume.workspace();
	await prepareHome(disposables, paths, workspace?.directory);

	const ddl: Record<string, string> = {};
	const worlds = await settleAll(
		root.case.world.map(async ({ server, tools, inserts }) => {
			const template = await starts.template(server);
			if (typeof template.ddl !== 'undefined') ddl[server.id] = template.ddl;

			// The Resume Data holds a database for every Fake Server.
			const database =
				typeof resume === 'undefined'
					? server.database.open(disposables, template.bytes, inserts)
					: server.database.open(
							disposables,
							await readDatabase(resume.databases, server.id),
						);
			return { server, tools, database };
		}),
	);

	const run: Writable<AgentRun> = {
		agent,
		prompt: message.case.prompt,
		settings: message.settings,
		raw: join(logs, '+raw.jsonl'),
		...paths,
		plugins,
		worlds,
		before: workspace?.hashes ?? new Map<string, string>(),
		signal,
	};
	if (typeof resume !== 'undefined') run.resume = resume;
	return { worlds, ddl, agent: await runAgent(run) };
}
