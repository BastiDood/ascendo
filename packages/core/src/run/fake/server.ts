import type { McpSdkServerConfigWithInstance } from '@anthropic-ai/claude-agent-sdk';
import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import {
	CallToolRequestSchema,
	ListToolsRequestSchema,
	ToolSchema,
} from '@modelcontextprotocol/sdk/types.js';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { NodeSQLiteDatabase } from 'drizzle-orm/node-sqlite';
import type { JsonValue } from 'type-fest';

import type { CallResult, Fault } from '#index.ts';
import type { ToolExport } from '#run/parse.ts';

import { error, file, link, structured } from './context.ts';
import { readFiles } from './files.ts';
import { convertError, convertResult } from './result.ts';

export interface FakeTool {
	readonly name: string;
	readonly tool: ToolExport;
}

export interface FakeServerOptions {
	readonly id: string;
	readonly tools: readonly FakeTool[];
	readonly db: NodeSQLiteDatabase;
	readonly faults: Readonly<Partial<Record<string, readonly Fault[]>>>;
}

export interface Recorded {
	readonly attempt: number;
	readonly input: unknown;
	readonly result: CallResult<JsonValue>;
}

interface Registered {
	readonly tool: ToolExport;
	readonly recorded: Recorded[];
}

interface Call {
	readonly tool: ToolExport;
	readonly attempt: number;
	readonly args: unknown;
	readonly db: NodeSQLiteDatabase;
	readonly faults: readonly Fault[];
}

const TARGET = 'draft-2020-12';

export function createFakeServer({ id, tools, db, faults }: FakeServerOptions) {
	const byName = new Map<string, Registered>(
		tools.map(({ name, tool }) => [name, { tool, recorded: [] }]),
	);
	const calls = new Map(byName.entries().map(([name, { recorded }]) => [name, recorded]));
	const listed = tools.map(({ name, tool }) => describeTool(name, tool));

	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities: { tools: {} } });
	mcp.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listed }));
	mcp.server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
		const { name, arguments: args = {} } = params;
		const registered = byName.get(name);
		if (typeof registered === 'undefined') {
			const { response } = convertError(`Unknown tool ${name}.`);
			return response;
		}

		const { tool, recorded } = registered;
		const attempt = recorded.length + 1;
		const { input, converted } = await callTool({
			tool,
			attempt,
			args,
			db,
			faults: faults[name] ?? [],
		});

		recorded.push({ attempt, input, result: converted.recorded });
		return converted.response;
	});

	const config = {
		type: 'sdk',
		name: id,
		instance: mcp,
	} satisfies McpSdkServerConfigWithInstance;
	return { config, calls };
}

function describeTool(name: string, { description, input, output }: ToolExport) {
	const tool = {
		name,
		description,
		inputSchema: input['~standard'].jsonSchema.input({ target: TARGET }),
	};
	return ToolSchema.parse(
		typeof output === 'undefined'
			? tool
			: { ...tool, outputSchema: output['~standard'].jsonSchema.output({ target: TARGET }) },
	);
}

async function callTool({ tool, attempt, args, db, faults }: Call) {
	const fault = faults.find(
		({ attempt: target }) => typeof target === 'undefined' || target === attempt,
	);
	if (typeof fault !== 'undefined') return { input: args, converted: convertError(fault.error) };

	const validated = await tool.input['~standard'].validate(args);
	const { issues } = validated;
	if (typeof issues !== 'undefined') {
		return {
			input: args,
			converted: convertError(describeIssues('The input is invalid', issues)),
		};
	}

	const { value: input } = validated;
	const ctx = { input, db, call: { attempt }, error, structured, file, link };
	const converted = convertResult(await readFiles(tool.handler(ctx)));

	const { output } = tool;
	const { structured: value } = converted;
	if (typeof output === 'undefined' || typeof value === 'undefined') return { input, converted };

	const checked = await output['~standard'].validate(value);
	if (typeof checked.issues === 'undefined') return { input, converted };

	const message = describeIssues(
		'The structured result does not match the output schema',
		checked.issues,
	);
	return { input, converted: convertError(message) };
}

function describeIssues(summary: string, issues: readonly StandardSchemaV1.Issue[]) {
	const lines = issues.map(({ message, path = [] }) => {
		const where = path
			.map(segment => (typeof segment === 'object' ? segment.key : segment))
			.join('.');
		return where === '' ? `- ${message}` : `- ${where}: ${message}`;
	});
	return [`${summary}:`, ...lines].join('\n');
}
