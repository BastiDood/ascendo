import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import type { ToolDefinition, ToolServer } from '#adapter/tools.ts';
import type { CallResult } from '#contract/tool.ts';
import type { Fault } from '#contract/world.ts';
import { AscendoError } from '#errors.ts';
import type { FaultedTool, NamedTool, ToolExport } from '#run/discover/index.ts';

import { error, file, link, structured } from './context.ts';
import { readFiles } from './files.ts';
import { parseToolResult } from './parse.ts';
import { convertError, convertResult } from './result.ts';

export interface ToolServerOptions {
	readonly id: string;
	readonly tools: readonly FaultedTool<NamedTool>[];
	readonly listing: ToolListing;
	/** What every handler receives as `db`. */
	readonly db: unknown;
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
	readonly db: unknown;
	readonly faults: readonly Fault[];
}

const TARGET = 'draft-2020-12';

// MCP advertises only object schemas for the input and the output of a tool.
const ObjectSchema = z.object({ type: z.literal('object') }).catchall(z.json());

/** The answer to `tools/list`, the same for every session of the server. */
export function listTools(tools: readonly NamedTool[]) {
	return tools.map(({ name, tool }) => describeTool(name, tool));
}

export type ToolListing = ReturnType<typeof listTools>;

/** The calls of each tool by tool name, so that graders see every call in order. */
export function createToolServer({ id, tools, listing, db, onFailure }: ToolServerOptions) {
	const byName = new Map<string, Registered>(
		tools.map(({ tool: { name, tool }, faults }) => [name, { tool, faults, recorded: [] }]),
	);
	const calls = new Map(byName.entries().map(([name, { recorded }]) => [name, recorded]));

	const server = {
		id,
		tools: listing,
		async call(name, args) {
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
		},
	} satisfies ToolServer;

	return { server, calls };
}

function describeTool(name: string, { input, output, handler: _, ...metadata }: ToolExport) {
	const tool = {
		...metadata,
		name,
		inputSchema: ObjectSchema.parse(input['~standard'].jsonSchema.input({ target: TARGET })),
	} satisfies ToolDefinition;

	return typeof output === 'undefined'
		? tool
		: ({
				...tool,
				outputSchema: ObjectSchema.parse(
					output['~standard'].jsonSchema.output({ target: TARGET }),
				),
			} satisfies ToolDefinition);
}

async function callOrReport(
	call: Call,
	failure: ToolFailure,
	onFailure: ToolServerOptions['onFailure'],
) {
	try {
		return await callTool(call);
	} catch (error) {
		onFailure(new FakeToolError(failure, { cause: error }));
		// The run aborts on the failure. This answer thus only ends the call.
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
	const converted = convertResult(await readFiles(parseToolResult(tool.handler(ctx))));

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
