import { writeFile } from 'node:fs/promises';

import { z } from 'zod';

import { piecesOf } from './lines/index.ts';

const Wrapped = z.strictObject({ value: z.unknown() });

/** Stands for the credential of a harness in every text that Ascendo writes. */
export const CREDENTIAL = '{{ascendo:credential}}';

/**
 * Redacts every string of a JSON value. A value without the credential stays the same object. A
 * strict `schema` makes a new field fail here instead of passing unread.
 */
export function redactValue<Value>(value: Value, schema: z.ZodType<Value>, credential: string) {
	// Wrapped, so that an absent value has a text too.
	const text = JSON.stringify({ value });
	if (!text.includes(credential)) return value;

	const parsed: unknown = JSON.parse(redact(text, credential));
	const { value: redacted } = Wrapped.parse(parsed);
	return schema.parse(redacted);
}

interface Copy {
	readonly from: string;
	readonly to: string;
}

/** Copies a JSONL file line by line. A file without the credential keeps every byte. */
export async function copyRedacted({ from, to }: Copy, credential: string) {
	await writeFile(to, redactedPieces(from, credential));
}

async function* redactedPieces(file: string, credential: string) {
	for await (const piece of piecesOf(file)) yield redact(piece, credential);
}

/** A credential is a header value without quotes or backslashes. JSON text thus holds it as it is. */
export function redact(text: string, credential: string) {
	return text.replaceAll(credential, CREDENTIAL);
}
