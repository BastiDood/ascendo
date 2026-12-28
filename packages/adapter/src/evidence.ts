import { hash } from 'node:crypto';
import { posix, win32 } from 'node:path';

import type { AgentStatus, BlobPart, OpaquePart, Period, Reply, TokenUsage } from '@ascendo/core';
import type { Thread } from '@ascendo/core/harness';
import type { Except, Writable } from 'type-fest';
import { z } from 'zod';

import { posixPlaceholder } from './locations/index.ts';

/** The directory of the inline files below the evidence of a session. */
export const BLOBS = '+blobs';

/** Decodes a JSONL log line by line. The position of an entry is its line. */
export async function* decodeLines<Entry>(
	lines: AsyncIterable<string>,
	decode: (value: unknown) => Entry,
) {
	for await (const line of lines) {
		const value: unknown = JSON.parse(line);
		yield decode(value);
	}
}

const Tagged = z.object({ type: z.string() });
const Unknown = z.looseObject({ type: z.literal('unknown'), value: z.unknown() });

/**
 * A union that a later version of the Harness can extend. An object whose `type` is new stays whole
 * as `unknown`. An object with a listed `type` must parse.
 */
export function openUnion<Known extends z.ZodDiscriminatedUnion>(known: Known) {
	return z.preprocess(
		value => {
			const { type } = Tagged.parse(value);
			return listsTag(known, type) ? value : { type: 'unknown', value };
		},
		z.discriminatedUnion('type', [known, Unknown]),
	);
}

/** Parses a value whose `type` an option of `known` lists. Absent for a new `type`. */
export function parseListed<Known extends z.ZodDiscriminatedUnion>(known: Known, value: unknown) {
	const { type } = Tagged.parse(value);
	if (listsTag(known, type)) return known.parse(value);
}

/** Whether an option of `known` has this tag. A value with such a tag must parse. */
export function listsTag({ _zod: { def, propValues } }: z.ZodDiscriminatedUnion, tag: string) {
	return propValues[def.discriminator]?.has(tag) === true;
}

interface Inline {
	readonly data: string;
	readonly mediaType: string;
	/** The file name or the path that the agent opened. */
	readonly file?: string | null | undefined;
}

/** The inline files of one session. Equal files share one copy. */
export class Blobs {
	readonly #seen = new Set<string>();
	#fresh: (readonly [path: string, bytes: Uint8Array])[] = [];

	/** The files since the last call. The caller stores them so that none stays in memory. */
	take() {
		const files = this.#fresh;
		this.#fresh = [];
		return files;
	}

	add({ data, mediaType, file }: Inline) {
		const bytes = Buffer.from(data, 'base64');
		const digest = hash('sha256', bytes);
		const path = `${BLOBS}/${digest}${extensionOf(mediaType)}`;
		if (!this.#seen.has(path)) {
			this.#seen.add(path);
			this.#fresh.push([path, bytes]);
		}

		const part: Writable<BlobPart> = {
			type: 'blob',
			path,
			mediaType,
			bytes: bytes.byteLength,
			digest,
		};
		// A Windows path can reach any host in a stored log.
		if (typeof file === 'string') part.name = win32.basename(file);
		return part;
	}
}

/** The media types that a model accepts. A server can report any other text. */
function extensionOf(mediaType: string) {
	switch (mediaType) {
		case 'application/pdf':
			return '.pdf';
		case 'audio/mpeg':
			return '.mp3';
		case 'audio/wav':
			return '.wav';
		case 'image/gif':
			return '.gif';
		case 'image/jpeg':
			return '.jpg';
		case 'image/png':
			return '.png';
		case 'image/webp':
			return '.webp';
		default:
			return '';
	}
}

/** Keep the identity of an unfamiliar block. Its fields can hold anything. */
export function opaquePart(block: unknown) {
	const text = JSON.stringify(block);
	const part: Writable<OpaquePart> = {
		type: 'opaque',
		bytes: Buffer.byteLength(text),
		digest: hash('sha256', text),
	};
	if (
		typeof block === 'object' &&
		block !== null &&
		'type' in block &&
		typeof block.type === 'string'
	) {
		part.tag = block.type;
	}
	return part;
}

/** Resolve a Harness-reported read against the recorded command directory. Keep external paths distinct. */
export function readPath(path: string, cwd?: string) {
	const file = posixPlaceholder(path).replaceAll('\\', '/');
	const absolute =
		typeof cwd === 'string' && !win32.isAbsolute(file) && !file.startsWith('{{ascendo:')
			? `${cwd.replaceAll('\\', '/')}/${file}`
			: file;

	const separator = absolute.indexOf('/');
	const root = separator === -1 ? absolute : absolute.slice(0, separator);
	const workspace =
		root === '{{ascendo:cwd}}' || (root.startsWith('{{ascendo:cwd:') && root.endsWith('}}'));
	const target = workspace && separator !== -1 ? absolute.slice(separator + 1) : absolute;
	return posix.normalize(target);
}

type ModelUsage = Readonly<Record<string, TokenUsage>>;

/** A thread that still collects its replies and its periods. */
export interface ThreadDraft extends Except<Writable<Thread>, 'replies' | 'periods'> {
	replies?: Reply[];
	periods?: Writable<Period>[];
}

interface PeriodEnd {
	readonly endedAt: string | null | undefined;
	readonly status: AgentStatus;
	readonly reason?: string | null | undefined;
}

/** Null for a time that the Harness did not report. */
export function isoTime(milliseconds: number | null | undefined) {
	return typeof milliseconds === 'number' ? new Date(milliseconds).toISOString() : null;
}

export function startPeriod(
	thread: Pick<ThreadDraft, 'periods'>,
	startedAt: string | null | undefined,
) {
	thread.periods ??= [];
	thread.periods.push(metadata({ startedAt }));
}

/** An end without a start belongs to work before this session. */
export function endPeriod({ periods }: Pick<ThreadDraft, 'periods'>, end: PeriodEnd) {
	const period = periods?.at(-1);
	if (typeof period !== 'undefined') Object.assign(period, metadata({ ...end }));
}

/** Omit absent native metadata. Empty strings and zero timestamps are evidence. */
export function metadata<T extends Record<string, string | number | null | undefined>>(fields: T) {
	const result: Partial<{ [K in keyof T]: NonNullable<T[K]> }> = {};
	for (const key in fields) {
		if (!Object.hasOwn(fields, key)) continue;

		const value = fields[key];
		if (value !== null && typeof value !== 'undefined') result[key] = value;
	}
	return result;
}

/** Adds one reply of the model to its thread. */
export function countReply(
	thread: Pick<ThreadDraft, 'usage' | 'replies' | 'effort' | 'reasoningTokens'>,
	reply: Reply,
) {
	const { model, usage, reasoningTokens, effort } = reply;
	thread.usage = addUsage(thread.usage ?? {}, model, usage);
	thread.replies ??= [];
	thread.replies.push(reply);
	if (typeof effort === 'string') thread.effort = effort;
	if (typeof reasoningTokens === 'number') {
		thread.reasoningTokens ??= 0;
		thread.reasoningTokens += reasoningTokens;
	}
}

export function addUsage(usage: ModelUsage, model: string, tokens: TokenUsage) {
	const { [model]: known } = usage;
	return {
		...usage,
		[model]: typeof known === 'undefined' ? tokens : sumOf(known, tokens),
	} satisfies ModelUsage;
}

function sumOf(
	{ inputTokens, outputTokens, cacheReadInputTokens, cacheCreationInputTokens }: TokenUsage,
	{
		inputTokens: input,
		outputTokens: output,
		cacheReadInputTokens: read,
		cacheCreationInputTokens: written,
	}: TokenUsage,
) {
	return {
		inputTokens: inputTokens + input,
		outputTokens: outputTokens + output,
		cacheReadInputTokens: cacheReadInputTokens + read,
		cacheCreationInputTokens: cacheCreationInputTokens + written,
	} satisfies TokenUsage;
}
