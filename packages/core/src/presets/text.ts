import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Promisable } from 'type-fest';

import type { GradeContext, Assertion, AssertionResult } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

import { assertionFrom, pass, fail, unavailable } from './assertion.ts';
import { match, requireCondition, schemaIssues, type Predicate } from './match.ts';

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
			const values = new WeakMap<GradeContext, string>();
			return new TextSelection(this.#label, this.exists, async context => {
				const cached = values.get(context);
				if (typeof cached !== 'undefined') return cached;

				const text = await this.#read(context);
				return typeof text === 'string'
					? values.getOrInsertComputed(context, () => apply(text))
					: text;
			});
		});
	}

	/** Share one Standard Schema result across checks on this selection for a Run. */
	parse<T>(schema: StandardSchemaV1<unknown, T>): ParsedSelection<T> {
		const results = new WeakMap<GradeContext, Promise<StandardSchemaV1.Result<T>>>();
		const check = (expected?: Expectation<T>) => {
			let postprocess: ((value: T) => Promise<AssertionResult>) | undefined;
			if (typeof expected !== 'undefined') {
				requireCondition(expected);
				postprocess = async value => await satisfies(this.#label, value, expected);
			}

			return this.#check(async (text, context) => {
				const result = await results.getOrInsertComputed(
					context,
					async () => await schema['~standard'].validate(text),
				);
				if (typeof result.issues !== 'undefined') {
					const reason = schemaIssues([this.#label], result.issues).toArray().join('\n');
					return typeof postprocess === 'undefined' ? fail(reason) : unavailable(reason);
				}

				const checked = await postprocess?.(result.value);
				return checked ?? pass(`${this.#label} matched.`);
			});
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
		requireCondition(expected);
		return this.#check(async text => await satisfies(this.#label, text, expected));
	}

	#check(test: (text: string, context: GradeContext) => Promisable<AssertionResult>) {
		return assertionFrom(async context => {
			const text = await this.#read(context);
			if (typeof text === 'undefined') return unavailable(`${this.#label} is absent.`);
			return text === null
				? unavailable(`${this.#label} is not valid UTF-8 text.`)
				: await test(text, context);
		}, this.exists.sources);
	}
}

export async function satisfies<T>(label: string, value: T, expected: Expectation<T>) {
	const issues = await match(value, expected, [label]);
	return issues.length === 0 ? pass(`${label} matched.`) : fail(issues.join('\n'));
}
