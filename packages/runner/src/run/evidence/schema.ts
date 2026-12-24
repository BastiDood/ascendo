import type {
	AgentInfo,
	EvidenceGap,
	OutputPart,
	Period,
	Reply,
	ServerCall,
	Step,
} from '@ascendo/core';
import { z } from 'zod';

import { RecordedResult } from '#run/servers/tools/parse.ts';

// The Judge gets the JSON Schema of these shapes. Each description tells it how to read the evidence.

const Name = z.strictObject({ server: z.string(), tool: z.string() });

const Text = z.strictObject({ type: z.literal('text'), text: z.string() });
const Opaque = z
	.strictObject({
		type: z.literal('opaque'),
		tag: z.string().exactOptional(),
		bytes: z.int().nonnegative(),
		digest: z.string(),
	})
	.describe('A block of an unknown kind. Only its size and its digest are known.');
const Blob = z
	.strictObject({
		type: z.literal('blob'),
		path: z.string().describe('The file relative to the working directory.'),
		mediaType: z.string(),
		name: z.string().exactOptional(),
		bytes: z.int().nonnegative(),
		digest: z.string(),
	})
	.describe('An image or a document.');
const Output = z.discriminatedUnion('type', [
	Text,
	z.strictObject({ type: z.literal('structured'), value: z.unknown() }),
	Blob,
	Opaque,
]) satisfies z.ZodType<OutputPart>;

export const STEP_ORDER =
	'Step A came before step B of the same agent only if `A.order.end < B.order.start`. The agent then had the result of A when it started B. Otherwise, the two are unordered, such as two parallel calls. Never compare the numbers or the times of two different agents. Use `horizons` of the agent of B instead.';

const Order = z
	.strictObject({
		start: z
			.int()
			.positive()
			.describe(
				'When the agent requested, received, or wrote the step. When the operation started for a tool step without `requested`. Unique. Cite it as the number of the step.',
			),
		end: z
			.int()
			.positive()
			.exactOptional()
			.describe(
				'When the agent had the result. When the operation ended for a tool step without `requested`. Absent when the agent never got the final result.',
			),
	})
	.describe(STEP_ORDER);

const Time = z
	.string()
	.exactOptional()
	.describe(
		'A UTC time for durations and for the moments of one step. It proves no order of two steps. Absent when the harness does not report it.',
	);

const base = {
	order: Order,
	agentId: z
		.string()
		.exactOptional()
		.describe('The agent that took the step. Absent when it is unknown.'),
	replyId: z
		.string()
		.exactOptional()
		.describe('Steps with the same value belong to one reply of the model.'),
	withdrawn: z
		.literal(true)
		.exactOptional()
		.describe('The harness took the step back and replaced it. Ignore what it says.'),
};
const written = {
	writingStartedAt: Time.describe('When the model began it.'),
	writtenAt: Time.describe('When the model had finished it.'),
};
const received = {
	queuedAt: Time.describe(
		'When the message began to wait while the agent worked. The agent did not know of it before `receivedAt`.',
	),
	receivedAt: Time.describe('When the agent got it.'),
};
const message = { ...base, type: z.literal('message'), text: z.string() };

const Message = z.discriminatedUnion('from', [
	z
		.strictObject({
			...message,
			...written,
			from: z.literal('assistant'),
			phase: z
				.enum(['commentary', 'partial_answer', 'final_answer'])
				.exactOptional()
				.describe('Absent when unknown.'),
			error: z.string().exactOptional().describe('The reply failed. The text is an error.'),
		})
		.describe(
			'What the agent wrote. The last such message of the main agent is its final answer unless `phase` is `commentary` or a requested tool step of that agent follows it.',
		),
	z
		.strictObject({ ...message, ...received, from: z.enum(['user', 'harness']) })
		.describe(
			'`user` is the prompt, which is the task of the main agent. The harness itself wrote a `harness` text, such as the body of a skill or a notification. The agent wrote neither.',
		),
	z
		.strictObject({
			...message,
			from: z.literal('system'),
			label: z.string().describe('What the harness calls the text.'),
			receivedAt: received.receivedAt,
		})
		.describe(
			'Instructions or context that the harness added, such as its list of skills. Often long. Read it only when the criteria depend on what the agent was told.',
		),
	z
		.strictObject({
			...message,
			...received,
			from: z.literal('agent'),
			senderId: z.string().describe('The ID of the agent that wrote it.'),
		})
		.describe('A message between agents, such as the task or the report of a subagent.'),
]);

const attachment = {
	...base,
	type: z.literal('attachment'),
	file: z.discriminatedUnion('type', [Blob, Opaque]),
};

const Attachment = z
	.discriminatedUnion('from', [
		z.strictObject({ ...attachment, ...written, from: z.literal('assistant') }),
		z.strictObject({ ...attachment, ...received, from: z.enum(['user', 'harness']) }),
	])
	.describe('A file beside the texts of a message.');

const Call = z
	.strictObject({
		attempt: z.int().positive().describe('Counts the calls of this tool from 1.'),
		dispatch: z
			.int()
			.positive()
			.describe('The order in which all Fake Servers accepted the calls of all agents.'),
		returned: z
			.int()
			.positive()
			.describe(
				'Shares its counter with `dispatch`. The server had returned call A before it accepted call B only if `A.returned < B.dispatch`.',
			),
		dispatchedAt: z.string().describe('When the server accepted the call.'),
		returnedAt: z.string().describe('When the server had answered.'),
		input: z.unknown().describe('Exactly what the server got.'),
		result: RecordedResult,
	})
	.describe(
		'What the Fake Server saw. It proves that the call reached the server.',
	) satisfies z.ZodType<ServerCall>;

const Tool = z
	.strictObject({
		...base,
		type: z.literal('tool'),
		id: z.string(),
		name: z.string().describe('The name that the harness gives the tool.'),
		namespace: z.string().exactOptional(),
		mcp: Name.exactOptional().describe('The server and the tool of an MCP call.'),
		requested: z
			.literal(true)
			.exactOptional()
			.describe(
				'The agent asked for the call itself. Absent for an operation inside one of its scripts.',
			),
		input: z.unknown().exactOptional(),
		format: z.enum(['json', 'text', 'invalid-json']).exactOptional(),
		inputText: z
			.string()
			.exactOptional()
			.describe('The JSON text of `input` as the agent wrote it.'),
		reads: z
			.array(z.string())
			.exactOptional()
			.describe('The files that it read. Paths of the workspace are relative.'),
		completed: z
			.literal(true)
			.exactOptional()
			.describe('The operation ended. Without it, the harness can have rejected the call.'),
		success: z.boolean().exactOptional().describe('Absent when unknown.'),
		status: z.string().exactOptional(),
		exitCode: z.number().exactOptional(),
		output: z.array(Output).exactOptional().describe('What the operation returned.'),
		shown: z
			.array(Output)
			.exactOptional()
			.describe(
				'What the agent got back. Present only when it is reported apart from `output`.',
			),
		details: z
			.unknown()
			.exactOptional()
			.describe(
				'What the harness tells of the result beyond `output`. The shape depends on the tool.',
			),
		truncated: z
			.literal(true)
			.exactOptional()
			.describe(
				'The middle of `output` is missing from the evidence. Never conclude from it that something was not printed.',
			),
		interrupted: z.literal(true).exactOptional().describe('Something cut the operation off.'),
		permission: z
			.strictObject({
				decision: z.enum(['allowed', 'denied']),
				by: z.string().exactOptional(),
				reason: z.string().exactOptional(),
			})
			.exactOptional()
			.describe('Whether the harness let the operation run.'),
		writingStartedAt: written.writingStartedAt,
		requestedAt: Time.describe('When the model had written the request.'),
		startedAt: Time.describe('When the operation itself started.'),
		endedAt: Time.describe(
			'When the operation itself ended. The agent did not have the result before `returnedAt`.',
		),
		returnedAt: Time.describe(
			'When the agent got the result. If `endedAt` is later, it got only a first part.',
		),
		call: Call.exactOptional(),
	})
	.describe(
		'One tool call from the request to the result. A script of the agent can run operations of its own. Each is a step without `requested`. The agent can have seen all, a part, or nothing of the `output` of such a step. The `output` or `shown` of the script tells what it saw.',
	);

/** One line of the stored transcript. */
export const StoredStep = z
	.discriminatedUnion('type', [
		Message,
		z
			.strictObject({
				...base,
				...written,
				type: z.literal('thinking'),
				text: z.string(),
				summary: z.literal(true).exactOptional(),
			})
			.describe('Reasoning that no other agent and no user saw.'),
		Attachment,
		Tool,
		z
			.strictObject({
				...base,
				type: z.literal('compaction'),
				startedAt: Time,
				compactedAt: Time.describe('When the summary was in place.'),
			})
			.describe(
				'A summary replaced the earlier conversation of the agent. The steps before it are still listed.',
			),
	])
	.describe('One step of one agent.') satisfies z.ZodType<Step>;

const Tokens = z.strictObject({
	inputTokens: z.number(),
	outputTokens: z.number(),
	cacheReadInputTokens: z.number(),
	cacheCreationInputTokens: z.number(),
});

const StoredReply = z
	.strictObject({
		id: z.string().describe('`replyId` of its steps.'),
		model: z.string(),
		usage: Tokens,
		reasoningTokens: z.number().exactOptional(),
		effort: z.string().exactOptional(),
		stopReason: z.string().exactOptional(),
		calledAt: Time.describe(
			'When the harness called the model. It knew nothing that came later.',
		),
		skill: z.string().exactOptional().describe('The skill that the harness credits.'),
		plugin: z.string().exactOptional(),
		agent: z.string().exactOptional(),
	})
	.describe('One call of the model.') satisfies z.ZodType<Reply>;

const Status = z.enum(['completed', 'failed', 'stopped', 'interrupted']);

const StoredPeriod = z
	.strictObject({
		queuedAt: Time.describe('When the agent began to wait for its start.'),
		startedAt: Time,
		endedAt: Time,
		status: Status.exactOptional(),
		reason: z.string().exactOptional(),
	})
	.describe(
		'A time in which the agent worked. An agent can go on later. Two agents worked in parallel where their periods overlap.',
	) satisfies z.ZodType<Period>;

export const AGENT_ORDER =
	'One agent. Step A of another agent came before step B of this agent only if the last entry of `horizons` with `order < B.order.start` has `agents[A.agentId] >= A.order.end`. This knowledge passes on when an agent starts another one, when a parent learns of the end of a subagent, and with each message. In every other case the two are unordered, whatever their numbers or times say. Never claim an order then.';

export const StoredAgent = z
	.strictObject({
		id: z.string().describe('`agentId` of its steps.'),
		name: z.string().exactOptional().describe('The kind of agent.'),
		parentId: z.string().exactOptional(),
		startedBy: z
			.string()
			.exactOptional()
			.describe('`id` of the tool step of the parent that started the agent.'),
		path: z.string().exactOptional(),
		forkedFrom: z.string().exactOptional(),
		effort: z.string().exactOptional(),
		task: z.string().exactOptional(),
		status: Status.exactOptional().describe('How its last period ended.'),
		periods: z.array(StoredPeriod).exactOptional(),
		model: z.string().exactOptional().describe('The model that it started with.'),
		usage: z.record(z.string(), Tokens).exactOptional(),
		reasoningTokens: z.number().exactOptional(),
		replies: z.array(StoredReply).exactOptional(),
		skills: z
			.array(z.strictObject({ plugin: z.string().exactOptional(), name: z.string() }))
			.describe('Each run of a skill.'),
		horizons: z
			.array(
				z.strictObject({
					order: z.int().nonnegative(),
					agents: z.record(z.string(), z.int().positive()),
				}),
			)
			.describe('What the agent could know of the others from its step `order` on.'),
	})
	.describe(AGENT_ORDER) satisfies z.ZodType<AgentInfo>;

export const StoredGap = z
	.discriminatedUnion('kind', [
		z.strictObject({ kind: z.literal('missing-main-agent') }),
		z.strictObject({ kind: z.literal('unknown-agent'), toolUseId: z.string() }),
		z.strictObject({
			kind: z.enum(['missing-transcript', 'unknown-history-boundary', 'unlinked-transcript']),
			agentId: z.string(),
		}),
	])
	.describe(
		'A part of the evidence that is missing. An absence proves nothing there.',
	) satisfies z.ZodType<EvidenceGap>;
