import type { StandardSchemaV1 } from '@standard-schema/spec';

import type { GradeContext, Assertion, AssertionResult, Evaluation } from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

import { assertion, pass, fail, unavailable } from './assertion.ts';
import { match, requireCondition, type Predicate } from './match.ts';

export type Expectation<T> = StandardSchemaV1 | Predicate<T>;

type ReadText = (context: GradeContext) => Evaluation<string | null | undefined>;

export class TextSelection {
	readonly exists: Assertion;
	readonly #label: string;
	readonly #read: ReadText;

	constructor(label: string, exists: Assertion, read: ReadText) {
		this.#label = label;
		this.exists = exists;
		this.#read = read;
	}

	contains(literal: string) {
		if (typeof literal !== 'string' || literal.length === 0) {
			throw new AscendoError('Use a nonempty string for `contains`.');
		}

		return this.#check(text => ({
			value: text.includes(literal),
			rationale: `${this.#label} must contain \`${literal}\`.`,
		}));
	}

	equals(literal: string) {
		if (typeof literal !== 'string') throw new AscendoError('Use a string for `equals`.');
		return this.#check(text => ({
			value: text === literal,
			rationale: `${this.#label} must equal \`${literal}\`.`,
		}));
	}

	matches(pattern: RegExp) {
		if (!(pattern instanceof RegExp)) {
			throw new AscendoError('Use a regular expression for `matches`.');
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

	#check(test: (text: string) => Evaluation<AssertionResult>) {
		return assertion(async context => {
			const text = await this.#read(context);
			if (typeof text === 'undefined') return unavailable(`${this.#label} is absent.`);
			return text === null
				? unavailable(`${this.#label} is not valid UTF-8 text.`)
				: await test(text);
		});
	}
}

export async function satisfies<T>(label: string, value: T, expected: Expectation<T>) {
	const issues = await match(value, expected, [label]);
	return issues.length === 0 ? pass(`${label} matched.`) : fail(issues.join('\n'));
}
