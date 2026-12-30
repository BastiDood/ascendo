import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Promisable } from 'type-fest';

import type { GradeContext, Assertion, AssertionResult } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

import { assertionFrom, pass, fail, unavailable } from './assertion.ts';
import {
	parsePredicate,
	predicateMismatch,
	schemaIssues,
	validatorOf,
	type Predicate,
} from './match.ts';

export type Expectation<T> = StandardSchemaV1 | Predicate<T>;

export interface ParsedSelection<T> {
	/** Check schema acceptance or supply an expectation to check the parsed output. */
	readonly satisfies: (expected?: Expectation<T>) => Assertion;
}

type ReadText = (context: GradeContext) => Promisable<string | null | undefined>;
type Transform = (text: string) => string;

type TextOperation = 'contains' | 'equals' | 'matches';

class InvalidTextMatcherError extends AscendoError {
	override readonly name = 'InvalidTextMatcherError';
	readonly operation: TextOperation;

	constructor(operation: TextOperation, message: string) {
		super(message);
		this.operation = operation;
	}
}

export class TextSelection {
	readonly exists: Assertion;
	readonly #label: string;
	readonly #read: ReadText;
	#transforms?: WeakMap<Transform, TextSelection>;

	constructor(label: string, exists: Assertion, read: ReadText) {
		this.#label = label;
		this.exists = exists;
		this.#read = read;
	}

	/** Apply a pure transform once per selection and Run. Existence still checks the source. */
	transform(apply: Transform) {
		this.#transforms ??= new WeakMap<Transform, TextSelection>();
		return this.#transforms.getOrInsertComputed(apply, () => {
			const read = share(async context => {
				const text = await this.#read(context);
				return typeof text === 'string' ? apply(text) : text;
			});
			return new TextSelection(this.#label, this.exists, read);
		});
	}

	/** Share one Standard Schema result across checks on this selection for a Run. */
	parse<T>(schema: StandardSchemaV1<unknown, T>): ParsedSelection<T> {
		const read = share(async context => {
			const text = await this.#read(context);
			if (typeof text !== 'string') return text;

			const result = await schema['~standard'].validate(text);
			return typeof result.issues === 'undefined'
				? result
				: schemaIssues([this.#label], result.issues).toArray().join('\n');
		});
		const check = (expected?: Expectation<T>) => {
			let postprocess: ((value: T) => Promisable<AssertionResult>) | undefined;
			if (typeof expected !== 'undefined') postprocess = condition(this.#label, expected);
			return assertionFrom(async context => {
				const result = await read(context);
				if (typeof result === 'undefined' || result === null) return this.#missing(result);
				if (typeof result === 'string') {
					return typeof postprocess === 'undefined' ? fail(result) : unavailable(result);
				}

				const checked = await postprocess?.(result.value);
				return checked ?? pass(`${this.#label} matched.`);
			}, this.exists.sources);
		};
		return { satisfies: check };
	}

	contains(literal: string) {
		if (typeof literal !== 'string' || literal.length === 0) {
			throw new InvalidTextMatcherError('contains', 'Use a nonempty string for `contains`.');
		}

		return this.#check(text => ({
			value: text.includes(literal),
			rationale: `${this.#label} must contain \`${literal}\`.`,
		}));
	}

	equals(literal: string) {
		if (typeof literal !== 'string') {
			throw new InvalidTextMatcherError('equals', 'Use a string for `equals`.');
		}
		return this.#check(text => ({
			value: text === literal,
			rationale: `${this.#label} must equal \`${literal}\`.`,
		}));
	}

	matches(pattern: RegExp) {
		if (!(pattern instanceof RegExp)) {
			throw new InvalidTextMatcherError('matches', 'Use a regular expression for `matches`.');
		}

		return this.#check(text => ({
			value: text.search(pattern) !== -1,
			rationale: `${this.#label} must match \`/${pattern.source}/${pattern.flags}\`.`,
		}));
	}

	satisfies(expected: Expectation<string>) {
		return this.#check(condition(this.#label, expected));
	}

	#check(test: (text: string) => Promisable<AssertionResult>) {
		return assertionFrom(async context => {
			const text = await this.#read(context);
			return typeof text === 'string' ? await test(text) : this.#missing(text);
		}, this.exists.sources);
	}

	#missing(text: null | undefined) {
		return text === null
			? unavailable(`${this.#label} is not valid UTF-8 text.`)
			: unavailable(`${this.#label} is absent.`);
	}
}

/** Checks on the same selection share one outcome per Run, including a rejection. */
function share<T>(read: (context: GradeContext) => Promise<T>) {
	const values = new WeakMap<GradeContext, Promise<T>>();
	// oxlint-disable-next-line typescript/promise-function-async -- Return the shared promise without wrapping it per check.
	return (context: GradeContext) => values.getOrInsertComputed(context, read);
}

export function condition<T>(label: string, expected: Expectation<T>) {
	const path = [label];
	const standard = validatorOf(expected);
	if (typeof standard !== 'undefined') {
		return async (value: T) => {
			const result = await standard.validate(value);
			return typeof result.issues === 'undefined'
				? pass(`${label} matched.`)
				: fail(schemaIssues(path, result.issues).toArray().join('\n'));
		};
	}

	const test = parsePredicate(expected, 'Use a predicate or Standard Schema for `satisfies`.');
	return (value: T) => {
		const reason = predicateMismatch(test, value, path);
		return typeof reason === 'undefined' ? pass(`${label} matched.`) : fail(reason);
	};
}
