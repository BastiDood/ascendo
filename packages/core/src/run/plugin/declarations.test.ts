import { describe, expect, test } from 'vitest';
import { z } from 'zod';

import {
	AgentManifest,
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

describe('the manifest of an Agent Plugin', () => {
	const manifest = {
		$schema: 'https://agent-plugins.org/schemas/1.0.0/plugin.schema.json',
		name: 'triage.v2',
		author: { name: 'Probe' },
		keywords: ['triage'],
		extensions: {
			'com.openai': { hooks: './hooks.json', skills: './custom' },
			'com.example': 7,
		},
		category: 'Developer Tools',
	};

	test('accepts a manifest that Codex loads, with fields that Codex drops', () => {
		expect.assertions(1);

		expect(AgentManifest.parse(manifest)).toStrictEqual(manifest);
	});

	test.for([
		[
			'a schema of another version',
			{ $schema: 'https://agent-plugins.org/schemas/2.0.0/plugin.schema.json' },
		],
		['an uppercase name', { name: 'Triage' }],
		['a name that ends in a dot', { name: 'triage.' }],
		['a name with `--`', { name: 'tri--age' }],
		['a name of 65 characters', { name: 'n'.repeat(65) }],
		['a null field', { author: { name: null } }],
		['an author with another field', { author: { name: 'Probe', team: 'Triage' } }],
		['null keywords', { keywords: null }],
		['a keyword that is no text', { keywords: [7] }],
		['extensions that are no object', { extensions: ['com.openai'] }],
		['a Codex extension that is no object', { extensions: { 'com.openai': './codex.json' } }],
	] as const)('rejects %s', ([, change]) => {
		expect.assertions(1);

		expect(() => AgentManifest.parse({ ...manifest, ...change })).toThrow(z.ZodError);
	});
});

describe('a broken .mcp.json', () => {
	test('fails instead of naming a server mcpServers', () => {
		expect.assertions(1);

		expect(() => ClaudeMcpFile.parse({ mcpServers: { tracker: 'not a server' } })).toThrow(
			z.ZodError,
		);
	});
});
