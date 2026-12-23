import { z } from 'zod';

import type {
	Metric,
	MetricResult,
	GradeContext,
	Assertion,
	AssertionResult,
	Evaluation,
} from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

import { boundsOf, describeBounds, parseTimes, withinBounds, type Times } from './match.ts';

export function measured(value: number, rationale: string) {
	parse(UNIT, 'A score must be a finite number from `0` to `1`.', value);
	return { value, rationale };
}

const UNIT = z.number().min(0).max(1);
const ASSERTION_RESULT = z.object({ value: z.boolean().nullable(), rationale: z.string() });
const METRIC_RESULT = z.object({ value: UNIT.nullable(), rationale: z.string() });

const EVALUATOR = z.function({ input: [z.unknown()] });
const ASSERTION = z.object({ kind: z.literal('assertion'), evaluate: EVALUATOR });
const METRIC = z.object({ kind: z.literal('metric'), evaluate: EVALUATOR });

export function metric(evaluate: Metric['evaluate']) {
	return { kind: 'metric', evaluate } satisfies Metric;
}

export function threshold(source: Metric, minimum: number) {
	parse(UNIT, 'A threshold must be a finite number from `0` to `1`.', minimum);
	const { evaluate } = parse(METRIC, '`threshold` needs a Metric.', source);
	return assertion(async context => {
		const result = await evaluate(context);
		return compare(parse(METRIC_RESULT, 'Invalid Metric result.', result), minimum);
	});
}

function compare({ value, rationale }: MetricResult, minimum: number) {
	if (value === null) return unavailable(rationale);

	const summary = `Measured \`${value}\`. Required at least \`${minimum}\`.`;
	return value >= minimum ? pass(summary) : fail(`${summary}\n${rationale}`);
}

export function not(check: Assertion) {
	const child = parseAssertion(check);
	return assertion(async context => negate(await child.evaluate(context)));
}

function negate({ value, rationale }: AssertionResult) {
	if (value === null) return unavailable(rationale);
	return value
		? fail(`The excluded check passed.\n${rationale}`)
		: pass('The excluded check did not pass.');
}

export function and(...checks: readonly Assertion[]) {
	return combine(checks, true);
}

export function or(...checks: readonly Assertion[]) {
	return combine(checks, false);
}

/** Strong Kleene logic. Stop on the first decisive result. Unavailable is never decisive. */
function combine(checks: readonly Assertion[], identity: boolean) {
	const children: Assertion[] = [];
	for (const check of checks) {
		const child = parseAssertion(check);

		if (checks.length === 1) return child;
		children.push(child);
	}

	return assertion(async context => {
		const reasons: string[] = [];
		let uncertain = false;
		let index = 0;
		for await (const result of evaluateChildren(children, context)) {
			++index;
			if (result.value === null) {
				if (!uncertain) {
					reasons.length = 0;
					uncertain = true;
				}

				reasons.push(result.rationale);
			} else if (result.value !== identity) {
				return result.value ? pass(`Alternative ${index} passed.`) : result;
			} else if (!identity && !uncertain) {
				reasons.push(result.rationale);
			}
		}

		if (uncertain) return unavailable(reasons.join('\n'));
		return identity
			? pass(index === 0 ? 'No requirements.' : `All ${index} checks passed.`)
			: fail(reasons.length === 0 ? 'No alternatives.' : reasons.join('\n'));
	});
}

/** Pull one result at a time so a decisive check can stop evaluation. */
async function* evaluateChildren(children: readonly Assertion[], context: GradeContext) {
	for (const child of children) yield child.evaluate(context);
}

function parseAssertion(check: Assertion) {
	const { evaluate } = parse(
		ASSERTION,
		'Expected an Assertion. Apply `threshold` to a Metric first.',
		check,
	);
	return assertion(async context =>
		parse(ASSERTION_RESULT, 'Invalid Assertion result.', await evaluate(context)),
	);
}

export interface Occurrence extends Assertion {
	readonly times: (times: Times) => Assertion;
}

export function occurrence(
	evaluate: (context: GradeContext, times?: Times) => Evaluation<AssertionResult>,
) {
	return Object.assign(assertion(evaluate), {
		times(times: Times) {
			const expected = parseTimes(times);
			return assertion(async context => await evaluate(context, expected));
		},
	});
}

export function assertion(evaluate: Assertion['evaluate']) {
	return { kind: 'assertion', evaluate } satisfies Assertion;
}

function parse<T>(schema: z.ZodType<T>, message: string, value: unknown) {
	try {
		return schema.parse(value);
	} catch (error) {
		throw new AscendoError(message, { cause: error });
	}
}

/** Every possible count must satisfy the bound. No possible match is a definite failure. */
export function countResult(label: string, minimum: number, maximum: number, times?: Times) {
	const bounds = boundsOf(times);
	const open = Number.isFinite(maximum) ? `${minimum} to ${maximum}` : `at least ${minimum}`;
	const range = minimum === maximum ? String(minimum) : open;
	const rationale = `${label} must match ${describeBounds(bounds)} times. Observed ${range}.`;
	if (minimum > bounds.max || maximum < bounds.min) return fail(rationale);
	return withinBounds(minimum, bounds) && withinBounds(maximum, bounds)
		? pass(rationale)
		: unavailable(rationale);
}

export function fail(rationale: string) {
	return { value: false, rationale } as const;
}

export function pass(rationale: string) {
	return { value: true, rationale } as const;
}

export function unavailable(rationale: string) {
	return { value: null, rationale } as const;
}
