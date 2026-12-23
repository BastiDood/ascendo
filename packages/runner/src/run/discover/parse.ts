import {
	type Config,
	type GroupConfig,
	type PluginReads,
	type FailureRate,
	type GradeContext,
	type Grader,
	type GraderEnforcement,
	type GraderSettings,
	type PassRate,
	type Fault as FaultContract,
	AscendoError,
} from '@ascendo/core';
import { Row, type DatabaseAdapter } from '@ascendo/core/database';
import type { Harness } from '@ascendo/core/harness';
import type { Policy } from '@ascendo/reporter';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonObject, UnknownRecord } from 'type-fest';
import { z } from 'zod';

import { parseScore } from '#run/grade/score.ts';
import { HarnessId } from '#run/harness-id.ts';
import { ROLES } from '#run/role.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#run/wave.ts';
import { accepts } from '#schema.ts';

import { selectHarnesses } from './harnesses.ts';
import type { NamedTrigger } from './triggers.ts';

export class InvalidSuiteFileError extends AscendoError {
	override readonly name = 'InvalidSuiteFileError';
	readonly file: string;

	constructor(file: string, cause: unknown) {
		super(`\`${file}\` is invalid.`, { cause });
		this.file = file;
	}
}

/** The section of a harness in a front matter does not pass the `overrides` of that harness. */
export class InvalidOverridesError extends AscendoError {
	override readonly name = 'InvalidOverridesError';
	readonly file: string;
	readonly harness: string;

	constructor(file: string, harness: string, issues: readonly StandardSchemaV1.Issue[]) {
		const lines = issues.map(({ message, path = [] }) => {
			const where = path
				.map(segment =>
					typeof segment === 'object' ? String(segment.key) : String(segment),
				)
				.join('.');
			return where === ''
				? `- \`harness.${harness}\`: ${message}`
				: `- \`harness.${harness}.${where}\`: ${message}`;
		});
		super([`\`${file}\` has invalid settings for \`${harness}\`:`, ...lines].join('\n'));
		this.file = file;
		this.harness = harness;
	}
}

/** A Case runs only on the Harnesses that its map names. Each section holds the overrides of one. */
export async function resolveHarnesses(
	file: string,
	harnesses: readonly Pick<Harness, 'id' | 'overrides'>[],
	selection?: HarnessSelection,
) {
	const ids = new Set(harnesses.values().map(({ id }) => id));
	const selected = selectHarnesses(file, ids, selection?.keys());
	const entries = await Promise.all(
		harnesses.map(async ({ id, overrides }) => {
			const section = selection?.get(id);
			if (typeof section === 'undefined') return [id, {}] satisfies [string, JsonObject];

			const result = await overrides['~standard'].validate(section);
			if (typeof result.issues !== 'undefined') {
				throw new InvalidOverridesError(file, id, result.issues);
			}
			return [id, result.value] satisfies [string, JsonObject];
		}),
	);
	return { selected, overrides: new Map(entries) };
}

/** Every suite file is parsed here once, so that nothing downstream handles unparsed values. */
export function parseSuiteFile<Output>(file: string, parse: () => Output) {
	try {
		return parse();
	} catch (error) {
		throw new InvalidSuiteFileError(file, error);
	}
}

const Count = z.int().min(1);

const NamedTrigger = z.strictObject({
	plugin: z.string().min(1),
	name: z.string().min(1),
}) satisfies z.ZodType<NamedTrigger>;

// The skills and the agents that a case expects to fire. A case without them expects none.
const Triggers = z.strictObject({
	skills: z.array(NamedTrigger).default([]),
	agents: z.array(NamedTrigger).default([]),
});

// Every case states what it measures, so that no verdict rests on a default.
const CaseRole = z.enum(ROLES);

// Keep every authored ID for lookup. A Zod record silently drops `__proto__`. The `overrides` of the
// harness parse its section.
const HarnessOverrides = z.preprocess(
	value =>
		typeof value !== 'object' || value === null || Array.isArray(value)
			? value
			: new Map(Object.entries(value)),
	z.map(z.string(), z.record(z.string(), z.unknown())),
);
const HarnessSelection = HarnessOverrides.transform((sections, { issues }) => {
	if (sections.size > 0) return sections;
	issues.push({
		code: 'custom',
		input: sections,
		message: 'Select at least one Harness or omit `harness` to run all.',
	});
	return z.NEVER;
});
export type HarnessSelection = z.infer<typeof HarnessSelection>;

// The plugins that a session loads together by the names of the plugin source.
const PluginSet = z.array(z.string().min(1)).min(1);

// The IDs of the fake servers that a session gets. An empty set gives it none.
const ServerSet = z.array(z.string().min(1));

const Session = z.strictObject({
	plugins: PluginSet.exactOptional(),
	servers: ServerSet.exactOptional(),
});

const Root = {
	after: z.never().exactOptional(),
	session: Session.prefault({}),
};

const Continued = {
	after: z.string(),
	session: z
		.never({ error: 'A continuation inherits its session from the Turn.' })
		.exactOptional(),
};

const MaxFailureRate = z
	.strictObject({ failures: z.int().min(0), per: Count })
	.transform(({ failures, per }, { issues }) => {
		if (failures <= per) {
			const { numerator, per: denominator } = reduceRatio(failures, per);
			return { failures: numerator, per: denominator };
		}

		issues.push({
			code: 'custom',
			input: failures,
			path: ['failures'],
			message: 'Failures cannot exceed the number of Runs in the ratio.',
		});
		return z.NEVER;
	})
	.nullable();

const Enforcement = z.strictObject({
	maxFailureRate: MaxFailureRate.exactOptional(),
	baseline: z
		.strictObject({ minPassRateChange: passRate(-1, 1).exactOptional() })
		.exactOptional(),
	pin: z
		.strictObject({
			maxPassRateDrop: passRate(0, 1).exactOptional(),
			maxEffectDrop: passRate(0, 2).exactOptional(),
		})
		.exactOptional(),
}) satisfies z.ZodType<GraderEnforcement>;

function passRate(min: number, max: number) {
	return z
		.strictObject({ passes: z.int(), per: Count })
		.transform(({ passes, per }, { issues }) => {
			if (passes >= min * per && passes <= max * per) {
				const { numerator, per: denominator } = reduceRatio(passes, per);
				return { passes: numerator, per: denominator };
			}

			issues.push({
				code: 'custom',
				input: passes,
				path: ['passes'],
				message: `The pass-rate ratio must be between ${min} and ${max}.`,
			});
			return z.NEVER;
		})
		.nullable();
}

/** Equivalent ratios have one representation in reports. */
function reduceRatio(numerator: number, per: number) {
	if (numerator === 0) return { numerator: 0, per: 1 };

	let divisor = per;
	let remainder = Math.abs(numerator);
	while (remainder !== 0) {
		const next = divisor % remainder;
		divisor = remainder;
		remainder = next;
	}
	return { numerator: numerator / divisor, per: per / divisor };
}

const GraderSettingsFields = {
	zeroOnFailure: z.boolean().exactOptional(),
	enforcement: Enforcement.exactOptional(),
};

const GraderOverrides = z.strictObject(GraderSettingsFields);
const JudgeOverrides = z.strictObject({ votes: Count.exactOptional() });

const GroupConfigExport = z.strictObject({
	grader: GraderOverrides.exactOptional(),
	judge: JudgeOverrides.exactOptional(),
}) satisfies z.ZodType<GroupConfig>;

export type GradingOverrides = z.infer<typeof GroupConfigExport>;

const CaseFields = {
	role: CaseRole,
	grader: GraderOverrides.prefault({}),
	judge: JudgeOverrides.prefault({}),
	triggers: Triggers.prefault({}),
	harness: HarnessSelection.exactOptional(),
};

const RootPrompt = z.strictObject({ ...CaseFields, ...Root });
const ContinuedPrompt = z.strictObject({ ...CaseFields, ...Continued });

/** The front matter of a Case. One with `after` continues a Turn. */
export function parsePrompt(attributes: UnknownRecord) {
	return 'after' in attributes ? ContinuedPrompt.parse(attributes) : RootPrompt.parse(attributes);
}

const TurnFields = { harness: HarnessOverrides.exactOptional() };
const RootTurn = z.strictObject({ ...TurnFields, ...Root });
const ContinuedTurn = z.strictObject({ ...TurnFields, ...Continued });

/** The front matter of a Turn. One with `after` follows another Turn. */
export function parseTurn(attributes: UnknownRecord) {
	return 'after' in attributes ? ContinuedTurn.parse(attributes) : RootTurn.parse(attributes);
}

const GraderFields = {
	...GraderSettingsFields,
	weight: z.number().min(0).default(1),
};

export const JudgeFields = z.strictObject({
	...GraderFields,
	votes: Count.exactOptional(),
	harness: HarnessOverrides.exactOptional(),
});

export type GradingDefaults = Pick<ConfigExport, 'grader' | 'judge'>;

export interface ComparisonLimit {
	readonly source: string;
	readonly limit: PassRate | null;
}

interface ResolvedGrading {
	readonly zeroOnFailure: boolean;
	readonly maxFailureRate: FailureRate | null;
	/** Suite-relative path of the declaration, including an explicit null. */
	readonly limitSource: string | null;
	/** A null entry means the limit has never been declared. */
	readonly comparisons: Readonly<Record<Policy, ComparisonLimit | null>>;
}

export interface JudgeFrontMatter
	extends
		Required<Omit<z.infer<typeof JudgeFields>, 'harness' | keyof GraderSettings>>,
		ResolvedGrading {}

export function inheritGrading(
	{ grader: defaults, judge: { votes } }: GradingDefaults,
	{ grader = {}, judge }: GradingOverrides,
	file: string,
) {
	return {
		grader: inheritGrader(defaults, grader, file),
		judge: { votes: judge?.votes ?? votes },
	};
}

export function inheritJudge(
	{ grader, judge }: GradingDefaults,
	fields: z.infer<typeof JudgeFields>,
	file: string,
) {
	const votes = fields.votes ?? judge.votes;
	return { ...inheritGrader(grader, fields, file), votes };
}

// An adapter is a plain object of functions, which `z.custom` keeps as it is.
const AdapterFunction = z.custom(value => typeof value === 'function', 'Expected a function.');

// `overrides` only needs to validate. It need not convert to JSON Schema.
const OverridesShape = z.looseObject({
	'~standard': z.looseObject({ version: z.literal(1), validate: AdapterFunction }),
});

const SessionFields = {
	// The adapter parsed them with a schema of its own.
	settings: z.record(z.string(), z.unknown()),
	overrides: OverridesShape,
};

const HarnessFields = {
	id: HarnessId,
	version: AdapterFunction,
	start: AdapterFunction,
	...SessionFields,
	scheduling: z
		.strictObject({
			runs: z.enum(['sequential', 'parallel']),
			votes: z.enum(['first-then-parallel', 'parallel']),
		})
		.exactOptional(),
	voting: z.looseObject(SessionFields).exactOptional(),
};

/** A judge harness has the fields of a harness; its own `judge` plays no part. */
const HarnessShape = z.looseObject({
	...HarnessFields,
	judge: z.looseObject(HarnessFields).exactOptional(),
});

const DatabaseShape = z.looseObject({
	ddl: AdapterFunction,
	isTable: AdapterFunction,
	open: AdapterFunction,
});

const HarnessExport = z.custom<Harness>(
	accepts(HarnessShape),
	'Expected a harness, such as `claude({ model })` from `@ascendo/adapter-claude`.',
);

const DatabaseExport = z.custom<DatabaseAdapter>(
	accepts(DatabaseShape),
	'Expected a database adapter, such as `DRIZZLE` from `@ascendo/state-drizzle`.',
);

// The programs of one plugin of `dangerouslyDeclaredReads` with the files that running them can read.
const PluginReads = z
	.record(z.string().min(1), z.array(z.string().min(1)).readonly())
	.readonly() satisfies z.ZodType<PluginReads>;

const ConfigExport = z.strictObject({
	harness: z.array(HarnessExport).min(1).readonly(),
	database: DatabaseExport.exactOptional(),
	concurrency: Count.default(1),
	stopOnRecordingFailure: z.boolean().default(false),
	judge: z.strictObject({ votes: Count.default(1) }).prefault({}),
	grader: GraderOverrides.prefault({}).transform(fields =>
		inheritGrader(
			{
				zeroOnFailure: false,
				maxFailureRate: null,
				limitSource: null,
				comparisons: {
					minPassRateChange: null,
					maxPassRateDrop: null,
					maxEffectDrop: null,
				},
			},
			fields,
			'+config.ts',
		),
	),
	session: Session.prefault({}),
	maxRuns: Count.min(FIRST_WAVE).default(DEFAULT_MAX_RUNS),
	dangerouslyDeclaredReads: z.record(z.string(), PluginReads).readonly().default({}),
}) satisfies z.ZodType<Config>;

export function inheritGrader<Fields extends GraderSettings>(
	{ zeroOnFailure, maxFailureRate, limitSource, comparisons }: ResolvedGrading,
	{
		zeroOnFailure: zero,
		enforcement: { maxFailureRate: failure, baseline, pin } = {},
		...fields
	}: Fields,
	file: string,
) {
	const allowance =
		typeof failure === 'undefined'
			? { maxFailureRate, limitSource }
			: { maxFailureRate: failure, limitSource: file };
	const minPassRateChange = baseline?.minPassRateChange;
	const { maxPassRateDrop, maxEffectDrop } = pin ?? {};
	return {
		...fields,
		zeroOnFailure: zero ?? zeroOnFailure,
		...allowance,
		comparisons: {
			minPassRateChange:
				typeof minPassRateChange === 'undefined'
					? comparisons.minPassRateChange
					: { source: file, limit: minPassRateChange },
			maxPassRateDrop:
				typeof maxPassRateDrop === 'undefined'
					? comparisons.maxPassRateDrop
					: { source: file, limit: maxPassRateDrop },
			maxEffectDrop:
				typeof maxEffectDrop === 'undefined'
					? comparisons.maxEffectDrop
					: { source: file, limit: maxEffectDrop },
		},
	};
}

export type ConfigExport = z.infer<typeof ConfigExport>;

const Fault = z.strictObject({
	attempt: Count.exactOptional(),
	error: z.string(),
}) satisfies z.ZodType<FaultContract>;

// Rows use the export name of their table in `+schema.ts`, so that a world names the same identifier as the schema code.
const Rows = z.record(z.string(), z.array(Row));

const ServerWorld = z.strictObject({
	rows: Rows.exactOptional(),
	faults: z.record(z.string(), z.array(Fault)).exactOptional(),
});

const WorldExport = z.record(z.string(), ServerWorld);
export type WorldExport = z.infer<typeof WorldExport>;

const GraderExport = z.strictObject({
	...GraderFields,
	cache: z.boolean().default(true),
	// The same holds for the score of a grader. A score that the grader returns at once parses too.
	check: z.function({
		input: [z.custom<GradeContext>()],
		output: z.promise(z.unknown().transform(parseScore)),
	}),
}) satisfies z.ZodType<Grader>;

export interface GraderExport
	extends Omit<z.infer<typeof GraderExport>, keyof GraderSettings>, ResolvedGrading {}

export const ConfigModule = z.object({ default: ConfigExport });
export const GroupConfigModule = z.object({ default: GroupConfigExport });
export const WorldModule = z.object({ default: WorldExport });
export const GraderModule = z.object({ default: GraderExport });

/** Turn assertions have no Case score or Run population. */
export const AssertionModule = z.object({
	default: GraderExport.pick({ check: true, cache: true }),
});
export const AssertionJudgeFields = JudgeFields.pick({ votes: true, harness: true });
