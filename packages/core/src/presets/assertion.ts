import type { Promisable } from 'type-fest';
import { z } from 'zod';

import {
	EvidenceSource,
	type Metric,
	type MetricResult,
	type GradeContext,
	type Assertion,
	type AssertionResult,
} from '#contract/grade.ts';
import { AscendoError } from '#errors.ts';

import { boundsOf, describeBounds, parseTimes, withinBounds, type Times } from './match.ts';
import { Bindings, mergeSources, type Inputs, type Selection } from './selection.ts';

export function measured(value: number, rationale: string) {
	parse(UNIT, 'score', value);
	return { value, rationale };
}

const UNIT = z.number().min(0).max(1);
const ASSERTION_RESULT = z.object({ value: z.boolean().nullable(), rationale: z.string() });
const METRIC_RESULT = z.object({ value: UNIT.nullable(), rationale: z.string() });

const CHECK = {
	evaluate: z.function({ input: [z.custom<GradeContext>()] }),
	sources: z.array(EvidenceSource),
};
const ASSERTION = z.object({ kind: z.literal('assertion'), ...CHECK });
const METRIC = z.object({ kind: z.literal('metric'), ...CHECK });

export function metric<const S extends Selection>(
	selection: S,
	evaluate: (inputs: Inputs<S>) => Promisable<MetricResult>,
): Metric {
	const bindings = new Bindings(selection);
	return {
		kind: 'metric',
		...withSources(bindings.bind(evaluate), bindings.sources),
	};
}

export function threshold(source: Metric, minimum: number) {
	parse(UNIT, 'minimum', minimum);
	const { evaluate, sources } = parse(METRIC, 'metric', source);
	return composed(async context => {
		const result = await evaluate(context);
		return compare(parse(METRIC_RESULT, 'metricResult', result), minimum);
	}, sources);
}

function compare({ value, rationale }: MetricResult, minimum: number) {
	if (value === null) return unavailable(rationale);

	const summary = `Measured \`${value}\`. Required at least \`${minimum}\`.`;
	return value >= minimum ? pass(summary) : fail(`${summary}\n${rationale}`);
}

export function not(check: Assertion) {
	const { evaluate, sources } = parseAssertion(check);
	return composed(async context => {
		const result = await evaluate(context);
		return negate(parse(ASSERTION_RESULT, 'assertionResult', result));
	}, sources);
}

function negate({ value, rationale }: AssertionResult) {
	if (value === null) return unavailable(rationale);
	return value
		? fail(`The excluded check passed.\n${rationale}`)
		: pass('The excluded check did not pass.');
}

export function and(...checks: readonly Assertion[]) {
	return combine(true, checks);
}

export function or(...checks: readonly Assertion[]) {
	return combine(false, checks);
}

/** Strong Kleene logic. Stop on the first decisive result. Unavailable is never decisive. */
function combine(identity: boolean, checks: readonly Assertion[]) {
	const children = checks.map(check => parseAssertion(check));
	const sources = mergeSources(children.values().flatMap(({ sources }) => sources));

	return composed(async context => {
		const reasons: string[] = [];
		let uncertain = false;
		let index = 0;
		for (const { evaluate } of children) {
			// oxlint-disable-next-line no-await-in-loop -- A decisive result must prevent the next Assertion from running.
			const value = await evaluate(context);
			const result = parse(ASSERTION_RESULT, 'assertionResult', value);

			if (children.length === 1) return result;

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
	}, sources);
}

function composed(evaluate: Assertion['evaluate'], sources: readonly EvidenceSource[]) {
	return { kind: 'assertion', sources, evaluate } satisfies Assertion;
}

function parseAssertion(check: Assertion) {
	return parse(ASSERTION, 'assertion', check);
}

export interface Occurrence extends Assertion {
	readonly times: (times: Times) => Assertion;
}

export function occurrence(
	evaluate: (context: GradeContext, times?: Times) => Promisable<AssertionResult>,
	sources: readonly EvidenceSource[],
) {
	return Object.assign(assertionFrom(evaluate, sources), {
		times(times: Times) {
			return assertionFrom(bindTimes(evaluate, times), sources);
		},
	});
}

function bindTimes<T>(evaluate: (context: GradeContext, times: Times) => T, times: Times) {
	const expected = parseTimes(times);
	return (context: GradeContext) => evaluate(context, expected);
}

export function assertion<const S extends Selection>(
	selection: S,
	evaluate: (inputs: Inputs<S>) => Promisable<AssertionResult>,
) {
	const bindings = new Bindings(selection);
	return assertionFrom(bindings.bind(evaluate), bindings.sources);
}

export function assertionFrom(
	evaluate: Assertion['evaluate'],
	sources: readonly EvidenceSource[],
): Assertion {
	return { kind: 'assertion', ...withSources(evaluate, sources) };
}

function withSources<T>(
	evaluate: (context: GradeContext) => Promisable<T>,
	sources: readonly EvidenceSource[],
) {
	const load = prepare<T>;
	return {
		sources,
		evaluate: sources.length === 0 ? evaluate : load.bind(null, sources, evaluate),
	};
}

function prepare<T>(
	sources: readonly EvidenceSource[],
	evaluate: (context: GradeContext) => Promisable<T>,
	context: GradeContext,
): Promisable<T> {
	if (typeof context.load === 'undefined') return evaluate(context);

	const loading = context.load(sources);
	return typeof loading === 'undefined'
		? evaluate(context)
		: evaluateLoaded(loading, context, evaluate);
}

async function evaluateLoaded<T>(
	loading: Promise<void>,
	context: GradeContext,
	evaluate: (context: GradeContext) => Promisable<T>,
) {
	await loading;
	return await evaluate(context);
}

type CheckField = 'score' | 'minimum' | 'metric' | 'metricResult' | 'assertion' | 'assertionResult';

class InvalidCheckError extends AscendoError {
	override readonly name = 'InvalidCheckError';
	readonly field: CheckField;

	constructor(field: CheckField, cause: unknown) {
		super(checkMessage(field), { cause });
		this.field = field;
	}
}

function checkMessage(field: CheckField) {
	switch (field) {
		case 'score':
			return 'A score must be a finite number from `0` to `1`.';
		case 'minimum':
			return 'A threshold must be a finite number from `0` to `1`.';
		case 'metric':
			return '`threshold` needs a Metric.';
		case 'metricResult':
			return 'Invalid Metric result.';
		case 'assertionResult':
			return 'Invalid Assertion result.';
		case 'assertion':
			return 'Expected an Assertion. Apply `threshold` to a Metric first.';
	}
}

function parse<T>(schema: z.ZodType<T>, field: CheckField, value: unknown) {
	try {
		return schema.parse(value);
	} catch (error) {
		throw new InvalidCheckError(field, error);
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
