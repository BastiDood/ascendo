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

import type { CallResult } from '#contract/tool.ts';
import type { Fault } from '#contract/world.ts';
import { AscendoError } from '#errors.ts';
import type { FaultedTool, NamedTool, ToolExport } from '#run/discover/index.ts';

import { error, file, link, structured } from './context.ts';
import { readFiles } from './files.ts';
import { convertError, convertResult } from './result.ts';

export interface FakeServerOptions {
	readonly id: string;
	readonly tools: readonly FaultedTool<NamedTool>[];
	readonly listing: ToolListing;
	readonly db: NodeSQLiteDatabase;
	/** Receives an unexpected failure of a tool, which would otherwise reach the agent instead of the run. */
	readonly onFailure: (error: FakeToolError) => void;
}

interface ToolFailure {
	readonly server: string;
	readonly tool: string;
	readonly attempt: number;
}

export class FakeToolError extends AscendoError implements ToolFailure {
	override readonly name = 'FakeToolError';
	readonly server: string;
	readonly tool: string;
	readonly attempt: number;

	constructor({ server, tool, attempt }: ToolFailure, options: ErrorOptions) {
		super(`Tool ${server}.${tool} failed on call ${attempt}.`, options);
		this.server = server;
		this.tool = tool;
		this.attempt = attempt;
	}
}

export interface Recorded {
	readonly attempt: number;
	/** The arguments as the agent sent them, so that graders match what the agent wrote. */
	readonly input: unknown;
	readonly result: CallResult<JsonValue>;
}

interface Registered {
	readonly tool: ToolExport;
	readonly faults: readonly Fault[];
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

/** The answer to `tools/list`, the same for every session of the server. */
export function listTools(tools: readonly NamedTool[]) {
	return tools.map(({ name, tool }) => describeTool(name, tool));
}

export type ToolListing = ReturnType<typeof listTools>;

export function createFakeServer({ id, tools, listing, db, onFailure }: FakeServerOptions) {
	const byName = new Map<string, Registered>(
		tools.map(({ tool: { name, tool }, faults }) => [name, { tool, faults, recorded: [] }]),
	);
	const calls = new Map(byName.entries().map(([name, { recorded }]) => [name, recorded]));

	const mcp = new McpServer({ name: id, version: '0.0.0' }, { capabilities: { tools: {} } });
	mcp.server.setRequestHandler(ListToolsRequestSchema, () => ({ tools: listing }));
	mcp.server.setRequestHandler(CallToolRequestSchema, async ({ params }) => {
		const { name, arguments: args = {} } = params;
		const registered = byName.get(name);
		if (typeof registered === 'undefined') {
			const { response } = convertError(`Unknown tool ${name}.`);
			return response;
		}

		const { tool, faults, recorded } = registered;
		const attempt = recorded.length + 1;
		const { recorded: result, response } = await callOrReport(
			{ tool, attempt, args, db, faults },
			{ server: id, tool: name, attempt },
			onFailure,
		);
		recorded.push({ attempt, input: args, result });

		return response;
	});

	const config = {
		type: 'sdk',
		name: id,
		instance: mcp,
	} satisfies McpSdkServerConfigWithInstance;

	return { config, calls };
}

function describeTool(name: string, { input, output, handler: _, ...metadata }: ToolExport) {
	const tool = {
		...metadata,
		name,
		inputSchema: input['~standard'].jsonSchema.input({ target: TARGET }),
	};

	return ToolSchema.parse(
		typeof output === 'undefined'
			? tool
			: { ...tool, outputSchema: output['~standard'].jsonSchema.output({ target: TARGET }) },
	);
}

async function callOrReport(
	call: Call,
	failure: ToolFailure,
	onFailure: FakeServerOptions['onFailure'],
) {
	try {
		return await callTool(call);
	} catch (error) {
		onFailure(new FakeToolError(failure, { cause: error }));
		// The run aborts on the failure, so this answer only ends the call.
		return convertError(`Tool ${failure.tool} failed.`);
	}
}

async function callTool({ tool, attempt, args, db, faults }: Call) {
	const fault = faults.find(
		({ attempt: target }) => typeof target === 'undefined' || target === attempt,
	);
	if (typeof fault !== 'undefined') return convertError(fault.error);

	const validated = await tool.input['~standard'].validate(args);
	const { issues } = validated;
	if (typeof issues !== 'undefined') {
		return convertError(describeIssues('The input is invalid', issues));
	}

	const { value: input } = validated;
	const ctx = { input, db, call: { attempt }, error, structured, file, link };
	const converted = convertResult(await readFiles(tool.handler(ctx)));

	const { output } = tool;
	const { structured: value } = converted;
	if (typeof output === 'undefined' || typeof value === 'undefined') return converted;

	const checked = await output['~standard'].validate(value);
	if (typeof checked.issues === 'undefined') return converted;

	const message = describeIssues(
		'The structured result does not match the output schema',
		checked.issues,
	);
	return convertError(message);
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
