import { inspect } from 'node:util';

import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { PartialDeep } from 'type-fest';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';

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
const PREDICATE = z.function({ input: [z.unknown()], output: z.boolean() });

type Validator = Pick<StandardSchemaV1.Props, 'validate'>;

// Keep the vendor's receiver when calling validate.
const VALIDATOR = z.transform((standard: Validator | null | undefined) => {
	if (
		typeof standard === 'object' &&
		standard !== null &&
		typeof standard.validate === 'function'
	) {
		return standard;
	}
});

const COUNT = z.int().nonnegative();
const COUNT_EXPECTATION = z.union([
	COUNT,
	z.strictObject({ min: COUNT.exactOptional(), max: COUNT.exactOptional() }),
]);

/** Parse once when a Suite constructs a count assertion. */
export function parseTimes(times: Times) {
	let expected: Times;
	try {
		expected = COUNT_EXPECTATION.parse(times);
	} catch (error) {
		throw new AscendoError(
			'Use a nonnegative integer or a range with `min` or `max` for `times`.',
			{ cause: error },
		);
	}

	const { min, max } = boundsOf(expected);
	if (min > max) throw new AscendoError('The `max` count must be at least `min`.');
	return expected;
}

/** An absent `times` means at least once. An absent bound of a range is open. */
export function boundsOf(times?: Times) {
	if (typeof times === 'number') return { min: times, max: times } satisfies Bounds;

	const { min = 0, max = Number.POSITIVE_INFINITY } = times ?? { min: 1 };
	return { min, max } satisfies Bounds;
}

export function requireCondition(expected: unknown) {
	if (typeof validatorOf(expected) !== 'undefined') return;
	parsePredicate(expected, 'Use a predicate or Standard Schema for `satisfies`.');
}

export interface Bounds {
	readonly min: number;
	readonly max: number;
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
	// Callable schemas such as ArkType types take precedence over predicates.
	const standard = validatorOf(expected);
	if (typeof standard !== 'undefined') return await matchSchema(path, value, standard);

	if (typeof expected === 'function') {
		const predicate = parsePredicate(expected);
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

async function matchArray(path: Path, value: unknown, expected: readonly unknown[]) {
	if (!Array.isArray(value)) return [issue(path, `expected an array, got ${show(value)}`)];
	if (value.length !== expected.length) {
		return [issue(path, `expected ${expected.length} items, got ${value.length}`)];
	}

	const nested = await Promise.all(
		expected
			.values()
			.map(async (item, index) => await match(value[index], item, [...path, index])),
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

	const nested = await Promise.all(
		expected.values().map(async ([key, item]) => {
			// An inherited name such as `constructor` is no key of the value.
			const field = Object.getOwnPropertyDescriptor(value, key);
			return await match(field?.value, item, [...path, key]);
		}),
	);
	return nested.flat();
}

function validatorOf(value: unknown) {
	if (typeof value !== 'function') {
		if (typeof value !== 'object') return;
		if (value === null) return;
	}

	if ('~standard' in value) return parseExpectation(VALIDATOR, value['~standard']);
}

function parseExpectation<T>(shape: z.ZodType<T>, value: unknown) {
	try {
		return shape.parse(value);
	} catch (error) {
		throw new TypeError('Invalid expectation.', { cause: error });
	}
}

async function matchSchema(path: Path, value: unknown, standard: Validator) {
	const { issues = [] } = await standard.validate(value);
	return issues.map(({ message, path: inner = [] }) =>
		issue(
			[
				...path,
				...inner
					.values()
					.map(segment => (typeof segment === 'object' ? segment.key : segment)),
			],
			message,
		),
	);
}

export function parsePredicate(predicate: unknown, message = 'Expected a predicate.') {
	try {
		return PREDICATE.parse(predicate);
	} catch (error) {
		throw new AscendoError(message, { cause: error });
	}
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
	return inspect(value, RENDERING);
}

/** An input can hold a whole file. Most candidates that fail are never shown. */
const RENDERING = {
	depth: 2,
	breakLength: Number.POSITIVE_INFINITY,
	maxStringLength: 1000,
	maxArrayLength: 10,
} as const;
