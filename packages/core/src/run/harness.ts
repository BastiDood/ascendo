import type { Writable } from 'type-fest';

import type { AgentRun, HarnessHost, HarnessSessions } from '#adapter/harness.ts';
import type { HostedServer, McpHost } from '#adapter/mcp.ts';
import type { ToolServer } from '#adapter/tools.ts';

import type { ConfigExport } from './discover/index.ts';

interface ProcessSessions {
	readonly reach: 'process';
	readonly sessions: HarnessSessions<ToolServer>;
}

interface EndpointSessions {
	readonly reach: 'endpoint';
	readonly sessions: HarnessSessions<HostedServer>;
	/** Discovery checked that a suite with servers has one. */
	readonly mcp?: McpHost;
}

/** The harness of the suite, started once for the invocation. */
export type StartedHarness = ProcessSessions | EndpointSessions;

export async function startHarness(config: ConfigExport, host: HarnessHost) {
	const { harness } = config;
	switch (harness.reach) {
		case 'process':
			return {
				reach: 'process',
				sessions: await harness.start(host),
			} satisfies ProcessSessions;
		case 'endpoint': {
			const started: Writable<EndpointSessions> = {
				reach: 'endpoint',
				sessions: await harness.start(host),
			};
			if ('mcp' in config && typeof config.mcp !== 'undefined') started.mcp = config.mcp;
			return started;
		}
	}
}

/** An endpoint harness reaches the servers that the MCP host serves for the length of the session. */
export async function runOnHarness(
	started: StartedHarness,
	run: Omit<AgentRun<ToolServer>, 'servers'>,
	servers: readonly ToolServer[],
) {
	switch (started.reach) {
		case 'process':
			return await started.sessions.agent({ ...run, servers });
		case 'endpoint': {
			if (servers.length === 0) return await started.sessions.agent({ ...run, servers: [] });
			if (typeof started.mcp === 'undefined') {
				throw new TypeError(
					'The harness reaches its servers at an endpoint, but no MCP host serves them.',
				);
			}

			await using hosted = await started.mcp.serve(servers, run.signal);
			return await started.sessions.agent({ ...run, servers: hosted.servers });
		}
	}
}
