import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonValue } from 'type-fest';
import { z } from 'zod';

import type { ToolDefinition } from '#adapter/tools.ts';
import type { CallRecord } from '#contract/tool.ts';
import type { Fault } from '#contract/world.ts';
import { AscendoError } from '#errors.ts';
import { redactValue, redact } from '#run/redact.ts';
import type { ToolFile } from '#suite/servers.ts';

import { error, file, link, structured } from './context.ts';
import { readFiles } from './files.ts';
import type { ToolExport } from './module.ts';
import { convertError, convertResult } from './result.ts';

export { HandlerModule, ToolModule } from './module.ts';

export interface NamedTool extends ToolFile {
	readonly tool: ToolExport;
}

/** A tool with the faults that the world gives it, so that no call looks its faults up. */
export interface FaultedTool<Tool> {
	readonly tool: Tool;
	readonly faults: readonly Fault[];
}

interface SessionTools {
	readonly nextSequence: () => number;
	readonly id: string;
	readonly tools: readonly FaultedTool<NamedTool>[];
	readonly db: unknown;
}

type OnFailure = (error: FakeToolError) => void;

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

type Recorded = CallRecord<JsonValue, JsonValue>;

interface Registered extends NamedTool {
	readonly faults: readonly Fault[];
	readonly recorded: Recorded[];
	attempts: number;
}

interface Call {
	readonly executed: Set<string>;
	readonly handlerPath: string;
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

/** Collect the call record for the Tools of one Session. */
export function bindTools(
	{ id, tools, db, nextSequence }: SessionTools,
	credential: string,
	onFailure: OnFailure,
) {
	const byName = new Map<string, Registered>(
		tools.map(({ tool, faults }) => [
			tool.name,
			{ ...tool, faults, recorded: [], attempts: 0 },
		]),
	);
	const calls = new Map(byName.entries().map(([name, { recorded }]) => [name, recorded]));

	const executed = new Set<string>();

	return { call, calls, executed };

	async function call(
		name: string,
		input: unknown,
		origin?: { readonly toolUseId: string; readonly threadId?: string },
	) {
		const registered = byName.get(name);
		if (typeof registered === 'undefined') {
			const { response } = convertError(`Unknown tool ${name}.`);
			return response;
		}

		// Snapshot the wire arguments before validation or a handler can change them.
		const wire = JSON.stringify(input);
		const scrubbed = redact(wire, credential);
		// oxlint-disable-next-line typescript/no-unsafe-assignment -- MCP arguments came over JSON
		const original: JsonValue = JSON.parse(scrubbed);
		const args = scrubbed === wire ? input : structuredClone(original);
		// Another call can advance the counter while this one awaits its result.
		const dispatch = nextSequence();
		const index = registered.attempts++;
		const { tool, faults, recorded, attempts: attempt, handler: handlerPath } = registered;
		const { recorded: result, response } = await callOrReport(
			{ tool, attempt, args, db, faults, executed, handlerPath },
			{ server: id, tool: name, attempt },
			onFailure,
		);
		recorded[index] = {
			...origin,
			dispatch,
			returned: nextSequence(),
			attempt,
			input: original,
			result: redactValue(result, credential),
		};

		return response;
	}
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

async function callOrReport(call: Call, failure: ToolFailure, onFailure: OnFailure) {
	try {
		return await callTool(call);
	} catch (error) {
		onFailure(new FakeToolError(failure, { cause: error }));
		// The run aborts on the failure. This answer thus only ends the call.
		return convertError(`Tool ${failure.tool} failed.`);
	}
}

async function callTool({ tool, attempt, args, db, faults, executed, handlerPath }: Call) {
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
	// Faults and invalid arguments skip the handler.
	executed.add(handlerPath);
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
			.map(segment => (typeof segment === 'object' ? String(segment.key) : String(segment)))
			.join('.');
		return where === '' ? `- ${message}` : `- ${where}: ${message}`;
	});

	return [`${summary}:`, ...lines].join('\n');
}
