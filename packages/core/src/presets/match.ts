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

class InvalidCountError extends AscendoError {
	override readonly name = 'InvalidCountError';
	readonly times: Times;

	constructor(times: Times, message: string, options?: ErrorOptions) {
		super(message, options);
		this.times = times;
	}
}

class InvalidExpectationError extends AscendoError {
	override readonly name = 'InvalidExpectationError';
	readonly path: Path;

	constructor(path: Path, cause: unknown, message = 'Invalid expectation.') {
		super(message, { cause });
		this.path = path;
	}
}

/** Parse once when a Suite constructs a count assertion. */
export function parseTimes(times: Times) {
	let expected: Times;
	try {
		expected = COUNT_EXPECTATION.parse(times);
	} catch (error) {
		throw new InvalidCountError(
			times,
			'Use a nonnegative integer or a range with `min` or `max` for `times`.',
			{ cause: error },
		);
	}

	const { min, max } = boundsOf(expected);
	if (min > max) throw new InvalidCountError(times, 'The `max` count must be at least `min`.');
	return expected;
}

const AT_LEAST_ONCE = { min: 1 } satisfies Range;

/** An absent `times` means at least once. An absent bound of a range is open. */
export function boundsOf(times: Times = AT_LEAST_ONCE) {
	if (typeof times === 'number') return { min: times, max: times } satisfies Bounds;

	const { min = 0, max = Number.POSITIVE_INFINITY } = times;
	return { min, max } satisfies Bounds;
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
export async function match(value: unknown, expected: unknown, path: Path) {
	const issues: Issues = [];
	const pending = visit(value, expected, path, issues);
	if (typeof pending !== 'undefined') await pending;
	return issues.length === 0 ? [] : issues.flat();
}

type Issues = (string | readonly string[])[];

/** Plain fields finish inline. Each container owns the failures of its children. */
function visit(
	value: unknown,
	expected: unknown,
	path: Path,
	issues: Issues,
): Promise<void> | undefined {
	try {
		const standard = validatorOf(expected);
		if (typeof standard !== 'undefined') return validateField(issues, path, value, standard);

		let fields: Iterable<[string | number, unknown]>;
		if (Array.isArray(expected)) {
			if (!Array.isArray(value)) {
				issues.push(issue(path, `expected an array, got ${show(value)}`));
				return;
			}
			if (value.length !== expected.length) {
				issues.push(issue(path, `expected ${expected.length} items, got ${value.length}`));
				return;
			}
			fields = expected.entries();
		} else if (typeof expected === 'object' && expected !== null) {
			if (typeof value !== 'object' || value === null || Array.isArray(value)) {
				issues.push(issue(path, `expected an object, got ${show(value)}`));
				return;
			}
			fields = Object.entries(expected);
		} else {
			matchScalar(path, value, expected, issues);
			return;
		}

		const pending: Promise<void>[] = [];
		for (const [key, item] of fields) {
			// An inherited name such as `constructor` is no key of the input.
			let field: unknown;
			if (typeof key === 'number' && Array.isArray(value)) {
				field = value[key];
			} else {
				const descriptor = Object.getOwnPropertyDescriptor(value, key);
				field = descriptor?.value;
			}

			const task = visit(field, item, [...path, key], issues);
			if (typeof task === 'undefined') continue;

			pending.push(task);
		}

		if (pending.length === 0) return;
		return finishFields(pending);
	} catch (error) {
		return Promise.reject(
			Error.isError(error) ? error : new InvalidExpectationError(path, error),
		);
	}
}

function matchScalar(path: Path, value: unknown, expected: unknown, issues: Issues) {
	if (typeof expected === 'function') {
		const mismatch = predicateMismatch(parsePredicate(expected), value, path);
		if (typeof mismatch !== 'undefined') issues.push(mismatch);
	} else if (!Object.is(value, expected)) {
		issues.push(issue(path, `expected ${show(expected)}, got ${show(value)}`));
	}
}

export function predicateMismatch(test: Predicate<unknown>, value: unknown, path: Path) {
	try {
		if (test(value)) return;
	} catch (error) {
		throw Error.isError(error) ? error : new InvalidExpectationError(path, error);
	}
	return issue(path, `${show(value)} fails the predicate`);
}

async function finishFields(pending: Promise<void>[]) {
	// Preserve the rejection order of nested validators and sibling predicates.
	await Promise.all(pending.values().map(async task => await task));
}

async function validateField(issues: Issues, path: Path, value: unknown, standard: Validator) {
	// Reserve a position before awaiting so validation speed cannot reorder diagnostics.
	const slot: string[] = [];
	issues.push(slot);
	const result = await standard.validate(value);
	if (typeof result.issues !== 'undefined') {
		for (const message of schemaIssues(path, result.issues)) slot.push(message);
	}
}

export function* schemaIssues(path: Path, issues: readonly StandardSchemaV1.Issue[]) {
	for (const { message, path: inner = [] } of issues) {
		const keys = inner
			.values()
			.map(segment => (typeof segment === 'object' ? segment.key : segment));
		yield issue([...path, ...keys], message);
	}
}

export function validatorOf(value: unknown) {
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

export function parsePredicate(predicate: unknown, message = 'Expected a predicate.') {
	try {
		return PREDICATE.parse(predicate);
	} catch (error) {
		throw new InvalidExpectationError([], error, message);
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
