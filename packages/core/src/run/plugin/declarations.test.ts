import { describe, expect, test } from 'vitest';

import {
	AgentMcpFile,
	ClaudeMcpFile,
	manifestServersOf,
	UnsupportedMcpError,
} from './declarations.ts';

describe('declarations of MCP servers', () => {
	test('reads the server names of both shapes of a Claude .mcp.json', () => {
		expect.assertions(2);

		const remote = { type: 'http', url: 'https://mcp.example.com/mcp' };

		expect(ClaudeMcpFile.parse({ mcpServers: { context7: remote } })).toStrictEqual([
			'context7',
		]);
		expect(
			ClaudeMcpFile.parse({ github: remote, tracker: { command: 'tracker' } }),
		).toStrictEqual(['github', 'tracker']);
	});

	test('reads the server names of an Agent Plugins mcp.json', () => {
		expect.assertions(1);

		const file = {
			$schema: 'https://agent-plugins.org/schemas/1.0.0/mcp.schema.json',
			mcpServers: { tracker: { type: 'streamable-http', url: 'https://mcp.example.com' } },
		};

		expect(AgentMcpFile.parse(file)).toStrictEqual(['tracker']);
	});

	test('splits manifest entries into inline servers and configuration files', () => {
		expect.assertions(1);

		const declared = ['./extra.json', { tracker: { command: 'tracker' } }];

		expect(manifestServersOf('reviews', declared)).toStrictEqual({
			names: ['tracker'],
			files: ['./extra.json'],
		});
	});

	test('rejects an MCPB bundle and a URL, whose server names only the bundle holds', () => {
		expect.assertions(2);

		expect(() => manifestServersOf('reviews', './server.mcpb')).toThrow(UnsupportedMcpError);
		expect(() => manifestServersOf('reviews', 'https://example.com/mcp')).toThrow(
			UnsupportedMcpError,
		);
	});
});

describe('a broken .mcp.json', () => {
	test('fails instead of naming a server mcpServers', () => {
		expect.assertions(1);

		const { success } = ClaudeMcpFile.safeParse({ mcpServers: { tracker: 'not a server' } });

		expect(success).toBe(false);
	});
});
