import { join } from 'node:path';

import { settleAll } from '@ascendo/adapter/settle';
import type { Condition } from '@ascendo/reporter';
import type { Except, Writable } from 'type-fest';

import { loadedPlugins } from '#plugins/index.ts';
import type { SessionPaths } from '#run/conversation/homes.ts';
import type { Invocation, ObservedCopy } from '#run/invocation.ts';
import type { OpenServer } from '#servers/index.ts';
import { readDatabase } from '#snapshots/index.ts';
import type { OpenMessage } from '#suite/keys.ts';
import type { Overrides } from '#suite/settings.ts';

import { prepareHome, runAgent, type AgentResult, type AgentRun } from './agent.ts';

/** One Session of an Attempt. It answers one message. */
export interface SessionJob extends Pick<AgentRun, 'prompt'> {
	readonly chain: string;
	/** Another message can follow. */
	readonly resumable: boolean;
	readonly condition: Condition;
	readonly message: OpenMessage;
	readonly overrides: Overrides;
	/** The plugins that the plugin condition loads; the baseline condition loads none of them. */
	readonly plugins: readonly string[];
	/** The private directories of the Session. */
	readonly paths: SessionPaths;
}

interface Launch extends Except<SessionJob, 'chain' | 'resumable'> {
	/** The directory of the raw logs. */
	readonly logs: string;
}

export interface Launched {
	readonly worlds: readonly OpenServer[];
	readonly ddl: Record<string, string>;
	/** The plugins that the session loaded. */
	readonly plugins: readonly ObservedCopy[];
	readonly agent: AgentResult;
}

/** The caller keeps the home and databases open through the last Store write. */
export async function launch(
	invocation: Invocation,
	disposables: AsyncDisposableStack,
	{ condition, message, overrides, paths, plugins: set, logs, prompt }: Launch,
) {
	const plugins = loadedPlugins(invocation.plugins, condition, set);
	const { ddl, ...opened } = await openStart(invocation, disposables, { message, paths });
	const { agentSettings, sandbox, signal } = invocation;
	const { settings } = agentSettings.get(overrides);

	const agent = await runAgent({
		prompt,
		raw: join(logs, '+raw.jsonl'),
		...opened,
		...paths,
		settings,
		plugins,
		sandbox,
		signal,
	});

	return {
		worlds: opened.worlds,
		ddl,
		plugins,
		agent,
	} satisfies Launched;
}

async function openStart(
	{ templates }: Invocation,
	disposables: AsyncDisposableStack,
	{ message, paths }: Opening,
) {
	const workspace =
		message.kind === 'first' ? message.start.root.workspace : await message.resume.workspace();
	await prepareHome(disposables, paths, workspace?.directory);
	const before = workspace?.hashes ?? new Map<string, string>();
	const ddl: Record<string, string> = {};
	const worlds = await settleAll(
		message.start.world.map(async ({ server, tools, inserts }) => {
			const template = await templates.get(server);
			if (typeof template.ddl !== 'undefined') ddl[server.id] = template.ddl;

			// The resume data holds a database for every Fake Server.
			const database =
				message.kind === 'first'
					? server.database.open(disposables, template.bytes, inserts)
					: server.database.open(
							disposables,
							await readDatabase(message.resume.databases, server.id),
						);
			return { server, tools, database };
		}),
	);

	const opened: Writable<OpenedStart> = { worlds, before, ddl };
	if (message.kind === 'next') opened.resume = message.resume;
	return opened;
}

interface OpenedStart extends Pick<AgentRun, 'worlds' | 'before' | 'resume'> {
	readonly ddl: Record<string, string>;
}

/** Where a session opens: its message and its home. */
interface Opening {
	readonly message: OpenMessage;
	readonly paths: SessionPaths;
}
