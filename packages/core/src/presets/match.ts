import { inspect } from 'node:util';

import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { PartialDeep } from 'type-fest';
import { z } from 'zod';

export type Predicate<T> = (value: T) => boolean;

/**
 * A deep subset of the value, a Standard Schema, or a predicate.
 * Nested positions of a subset accept a schema or a predicate at runtime too.
 */
export type Expected<T> = PartialDeep<T> | StandardSchemaV1 | Predicate<T>;

export interface Range {
	readonly min?: number;
	readonly max?: number;
}

/** An exact count or an inclusive range. */
export type Times = number | Range;

export type Path = readonly PropertyKey[];

// A function in an expected position is a predicate. Each call must return a boolean.
const PredicateShape = z.function({ input: [z.unknown()], output: z.boolean() });

// A value whose `~standard` property can validate is a Standard Schema, also when it is callable as
// an ArkType type is. Any other object is a subset.
const SchemaShape = z.custom<StandardSchemaV1>(isStandardSchema);

export interface Bounds {
	readonly min: number;
	readonly max: number;
}

/** An absent `times` means at least once. An absent bound of a range is open. */
export function boundsOf(times?: Times) {
	if (typeof times === 'undefined') {
		return { min: 1, max: Number.POSITIVE_INFINITY } satisfies Bounds;
	}
	if (typeof times === 'number') return { min: times, max: times } satisfies Bounds;

	const { min = 0, max = Number.POSITIVE_INFINITY } = times;
	return { min, max } satisfies Bounds;
}

export function withinBounds(count: number, { min, max }: Bounds) {
	return min <= count && count <= max;
}

export function describeBounds({ min, max }: Bounds) {
	if (min === max) return `exactly ${min}`;
	if (max === Number.POSITIVE_INFINITY) return `at least ${min}`;
	return min === 0 ? `at most ${max}` : `${min} to ${max}`;
}

/**
 * Lists how the value differs from the expectation; an empty list is a match.
 * Each issue starts with its location below `path`, such as `input.items[0].id`.
 */
export async function match(
	value: unknown,
	expected: unknown,
	path: Path,
): Promise<readonly string[]> {
	const schema = shaped(SchemaShape, expected);
	if (typeof schema !== 'undefined') return await matchSchema(path, value, schema['~standard']);

	const predicate = shaped(PredicateShape, expected);
	if (typeof predicate !== 'undefined') {
		return predicate(value) ? [] : [issue(path, `${show(value)} fails the predicate`)];
	}

	if (Array.isArray(expected)) return await matchArray(path, value, expected);
	if (typeof expected === 'object' && expected !== null) {
		return await matchRecord(path, value, Object.entries(expected));
	}

	return Object.is(value, expected)
		? []
		: [issue(path, `expected ${show(expected)}, got ${show(value)}`)];
}

async function matchSchema(path: Path, value: unknown, standard: StandardSchemaV1.Props) {
	const { issues = [] } = await standard.validate(value);
	return issues.map(({ message, path: inner = [] }) =>
		issue(
			[
				...path,
				...inner.map(segment => (typeof segment === 'object' ? segment.key : segment)),
			],
			message,
		),
	);
}

async function matchArray(path: Path, value: unknown, expected: readonly unknown[]) {
	if (!Array.isArray(value)) return [issue(path, `expected an array, got ${show(value)}`)];
	if (value.length !== expected.length) {
		return [issue(path, `expected ${expected.length} items, got ${value.length}`)];
	}

	const nested = await Promise.all(
		expected.map(async (item, index) => await match(value[index], item, [...path, index])),
	);
	return nested.flat();
}

async function matchRecord(
	path: Path,
	value: unknown,
	expected: readonly (readonly [string, unknown])[],
) {
	if (typeof value !== 'object' || value === null || Array.isArray(value)) {
		return [issue(path, `expected an object, got ${show(value)}`)];
	}

	const fields = new Map<string, unknown>(Object.entries(value));
	const nested = await Promise.all(
		expected.map(async ([key, item]) => await match(fields.get(key), item, [...path, key])),
	);
	return nested.flat();
}

function issue(path: Path, message: string) {
	return path.length === 0 ? message : `${formatPath(path)}: ${message}`;
}

function formatPath(path: Path) {
	return path
		.map((key, index) => {
			if (typeof key === 'number') return `[${key}]`;
			return index === 0 ? String(key) : `.${String(key)}`;
		})
		.join('');
}

function show(value: unknown) {
	return inspect(value, { depth: 2, breakLength: Number.POSITIVE_INFINITY });
}

function isStandardSchema(value: unknown) {
	if ((typeof value !== 'object' && typeof value !== 'function') || value === null) return false;
	if (!('~standard' in value)) return false;

	const { '~standard': standard } = value;
	return (
		typeof standard === 'object' &&
		standard !== null &&
		'validate' in standard &&
		typeof standard.validate === 'function'
	);
}

/** The value as the shape types it. Absent for a value without the shape. */
function shaped<T>(shape: z.ZodType<T>, value: unknown) {
	try {
		return shape.parse(value);
	} catch (error) {
		if (error instanceof z.ZodError) return;
		throw error;
	}
}
