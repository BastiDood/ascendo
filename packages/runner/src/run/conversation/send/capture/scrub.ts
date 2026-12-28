import type { PathMap } from '@ascendo/adapter/locations';
import type { CallRecord, CallResult, OutputPart, Period } from '@ascendo/core';
import type {
	Content,
	ContentRecord,
	LinkContent,
	ResponseContent,
	SessionRecord,
	Thread,
	ToolCompletion,
	ToolRequest,
} from '@ascendo/core/harness';
import type { Writable } from 'type-fest';

import type { AgentResult } from '#run/conversation/send/launch/agent.ts';

/** Scrub payloads after normalization. A machine name can also be a Harness field or tag. */
export function scrubRecord(record: SessionRecord, scrub: PathMap) {
	switch (record.kind) {
		case 'system':
			return { ...record, label: scrub(record.label), text: scrub(record.text) };
		case 'content': {
			const message: Writable<ContentRecord> = {
				...record,
				content: scrubPart(record.content, scrub),
			};
			if (typeof record.error !== 'undefined') message.error = scrub(record.error);
			return message;
		}
		case 'request':
			return scrubRequest(record, scrub);
		case 'completion':
			return scrubCompletion(record, scrub);
		case 'hidden':
			return {
				...record,
				input: withTexts(record.input, scrub),
				output: withTexts(record.output, scrub),
			};
		case 'compaction':
		case 'thread':
		case 'hook':
			return record;
	}
}

function scrubRequest(record: ToolRequest, scrub: PathMap) {
	const request: Writable<ToolRequest> = { ...record };
	if (typeof record.reads !== 'undefined') request.reads = record.reads.map(scrub);
	request.input =
		request.format === 'json' ? withTexts(request.input, scrub) : scrub(request.input);
	if ('inputText' in request) request.inputText = scrub(request.inputText);
	return request;
}

function scrubCompletion(record: ToolCompletion, scrub: PathMap) {
	const result: Writable<ToolCompletion> = { ...record };
	if ('input' in record) result.input = withTexts(record.input, scrub);
	if ('details' in record) result.details = withTexts(record.details, scrub);
	if (typeof record.reads !== 'undefined') result.reads = record.reads.map(scrub);
	if (typeof record.output !== 'undefined') {
		result.output = record.output.map(part => scrubPart(part, scrub));
	}

	const { permission } = record;
	if (typeof permission?.reason !== 'undefined') {
		result.permission = { ...permission, reason: scrub(permission.reason) };
	}
	return result;
}

function scrubPart<Part extends Content | OutputPart>(part: Part, scrub: PathMap) {
	switch (part.type) {
		case 'text':
		case 'thinking':
		case 'reasoning_summary':
			return { ...part, text: scrub(part.text) };
		case 'structured':
			return { ...part, value: withTexts(part.value, scrub) };
		case 'blob':
			return typeof part.name === 'undefined' ? part : { ...part, name: scrub(part.name) };
		case 'opaque':
			return part;
	}
}

export function scrubThread(thread: Thread, scrub: PathMap) {
	const result: Writable<Thread> = { ...thread };
	if (typeof thread.task !== 'undefined') result.task = scrub(thread.task);
	if (typeof thread.path !== 'undefined') result.path = scrub(thread.path);
	if (typeof thread.agent !== 'undefined') result.agent = scrub(thread.agent);
	if (typeof thread.periods !== 'undefined') {
		const periods: Period[] = [];
		for (const period of thread.periods) {
			periods.push(
				typeof period.reason === 'undefined'
					? period
					: { ...period, reason: scrub(period.reason) },
			);
		}
		result.periods = periods;
	}
	return result;
}

export function* scrubbedNames(invoked: AgentResult['outcome']['invoked'], scrub: PathMap) {
	for (const run of invoked) yield { ...run, name: scrub(run.name) };
}

export function scrubbedCalls(calls: AgentResult['calls'], scrub: PathMap) {
	const servers: Record<string, Record<string, CallRecord<unknown, unknown>[]>> = {};
	for (const [server, listing] of Object.entries(calls)) {
		const tools: Record<string, CallRecord<unknown, unknown>[]> = {};
		for (const [tool, records] of Object.entries(listing)) {
			tools[tool] = scrubbedRecords(records, scrub).toArray();
		}
		servers[server] = tools;
	}
	return servers;
}

function* scrubbedRecords(records: Iterable<CallRecord<unknown, unknown>>, scrub: PathMap) {
	for (const { input, result, ...call } of records) {
		yield {
			...call,
			input: withTexts(input, scrub),
			result: scrubResult(result, scrub),
		} satisfies CallRecord<unknown, unknown>;
	}
}

/** Only payloads belong to the Suite. A machine name may coincide with a protocol tag or key. */
export function scrubResult(result: CallResult<unknown>, scrub: PathMap) {
	switch (result.type) {
		case 'text':
		case 'error':
			return { type: result.type, text: scrub(result.text) };
		case 'structured':
			return { type: result.type, value: withTexts(result.value, scrub) };
		case 'blocks':
			return {
				type: result.type,
				content: result.content.map(block => scrubBlock(block, scrub)),
			};
	}
}

function scrubBlock(block: ResponseContent, scrub: PathMap) {
	switch (block.type) {
		case 'text':
			return { type: block.type, text: scrub(block.text) };
		case 'audio':
		case 'image':
			return { type: block.type, data: scrub(block.data), mimeType: scrub(block.mimeType) };
		case 'resource': {
			const { uri, mimeType, blob } = block.resource;
			return {
				type: block.type,
				resource: { uri: scrub(uri), mimeType: scrub(mimeType), blob: scrub(blob) },
			};
		}
		case 'resource_link': {
			const link: Writable<LinkContent> = {
				type: block.type,
				name: scrub(block.name),
				uri: scrub(block.uri),
			};
			if (typeof block.mimeType !== 'undefined') link.mimeType = scrub(block.mimeType);
			if (typeof block.description !== 'undefined') {
				link.description = scrub(block.description);
			}
			return link;
		}
	}
}

/** The JSON value with every text and every key mapped. */
// oxlint-disable-next-line slopstopper/no-unknown-returns -- the value of a tool can have any shape
function withTexts(value: unknown, map: PathMap): unknown {
	if (typeof value === 'string') return map(value);
	if (Array.isArray(value)) return value.map(item => withTexts(item, map));
	return typeof value !== 'object' || value === null
		? value
		: Object.fromEntries(
				Object.entries(value).map(([key, item]) => [map(key), withTexts(item, map)]),
			);
}
