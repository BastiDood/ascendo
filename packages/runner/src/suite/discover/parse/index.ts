import { dictionary } from '@ascendo/adapter/dictionary';
import {
	type Config,
	type GroupConfig,
	type FailureRate,
	type ResolutionRate,
	type Grader,
	type GradeContext,
	type GraderEnforcement,
	type GraderSettings,
	type PassRate,
	type Fault as FaultContract,
	AdapterSettings,
	AscendoError,
	EvidenceSource,
} from '@ascendo/core';
import { Row, type DatabaseProvider } from '@ascendo/core/database';
import type { Harness } from '@ascendo/core/harness';
import { CheckScore, type Policy, ROLES } from '@ascendo/reporter';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { Except, UnknownRecord } from 'type-fest';
import { z } from 'zod';

import type { Database } from '#database/index.ts';
import { HarnessId } from '#harness-id.ts';
import { DEFAULT_MAX_RUNS, FULL_MIN_RUNS } from '#schedule/limits.ts';
import { accepts } from '#schema.ts';
import type { FileTrigger, NamedTrigger } from '#suite/discover/cases/triggers.ts';
import { UnknownHarnessError, type HarnessSection } from '#suite/discover/harnesses.ts';

import { reduceRatio, UNIT_INTERVAL, PASS_RATE_CHANGE, EFFECT_DROP, type Bounds } from './ratio.ts';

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

/** Each section holds the overrides of one Harness. A Harness without a section has none. */
export async function resolveOverrides(
	file: string,
	sections: HarnessOverrides | undefined,
	harnesses: readonly HarnessSection[],
) {
	if (typeof sections === 'undefined') return new Map<string, AdapterSettings>();

	const schemas = new Map(harnesses.values().map(({ id, overrides }) => [id, overrides]));
	return new Map(
		await Promise.all(
			sections.entries().map(async ([id, section]) => {
				const schema = schemas.get(id);
				if (typeof schema === 'undefined') {
					throw new UnknownHarnessError(file, id, schemas.keys());
				}

				const result = await schema['~standard'].validate(section);
				if (typeof result.issues !== 'undefined') {
					throw new InvalidOverridesError(file, id, result.issues);
				}
				return [id, result.value] as const;
			}),
		),
	);
}

/** Every suite file is parsed here once, so that nothing downstream handles unparsed values. */
export function parseSuiteFile<Output>(file: string, parse: () => Output) {
	try {
		return parse();
	} catch (error) {
		throw new InvalidSuiteFileError(file, error);
	}
}

const COUNT = z.int().min(1);

const NamedTrigger = z.strictObject({
	plugin: z.string().min(1),
	name: z.string().min(1),
}) satisfies z.ZodType<NamedTrigger>;

const FileTrigger = z.strictObject({
	plugin: z.string().min(1),
	path: z.string().min(1),
}) satisfies z.ZodType<FileTrigger>;

// What the session of a prompt should fire. An empty list expects none. Without a list, nothing checks that kind.
const Triggers = z.strictObject({
	skills: z.array(NamedTrigger).exactOptional(),
	agents: z.array(NamedTrigger).exactOptional(),
	files: z.array(FileTrigger).exactOptional(),
});

// Every case states what it measures, so that no verdict rests on a default.
const CaseRole = z.enum(ROLES);

// The `overrides` of the harness parse its section.
export type HarnessOverrides = z.infer<typeof HarnessOverrides>;
const HarnessOverrides = dictionary(z.record(z.string(), z.unknown()));

// The plugins that a session loads together by the names of the plugin source.
const PluginSet = z.array(z.string().min(1)).min(1);

// The IDs of the fake servers that a session gets. An empty set gives it none.
const ServerSet = z.array(z.string().min(1));

export type SessionSelection = Readonly<z.infer<typeof Session>>;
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
		.never({ error: 'A Case with `after` takes its `session` from the root Case.' })
		.exactOptional(),
};

const MAX_FAILURE_RATE = z
	.strictObject({ failures: z.int().min(0), per: COUNT })
	.transform(({ failures, per }, { issues }) => {
		const ratio = reduceRatio(failures, per, UNIT_INTERVAL);
		if (typeof ratio !== 'undefined') return { failures: ratio.numerator, per: ratio.per };
		issues.push({
			code: 'custom',
			input: failures,
			path: ['failures'],
			message: 'Failures cannot exceed the number of Runs in the ratio.',
		});
		return z.NEVER;
	})
	.nullable();

const MIN_RESOLUTION_RATE = z
	.strictObject({ resolved: z.int().nonnegative(), per: COUNT })
	.transform(({ resolved, per }, { issues }) => {
		const ratio = reduceRatio(resolved, per, UNIT_INTERVAL);
		if (typeof ratio !== 'undefined') return { resolved: ratio.numerator, per: ratio.per };
		issues.push({
			code: 'custom',
			input: resolved,
			path: ['resolved'],
			message: 'Resolved Runs cannot exceed the number of Runs in the ratio.',
		});
		return z.NEVER;
	})
	.nullable()
	.exactOptional();

const ENFORCEMENT = z.strictObject({
	plugin: z
		.union([
			z.strictObject({
				minPassRate: passRate(UNIT_INTERVAL).exactOptional(),
				minResolutionRate: MIN_RESOLUTION_RATE,
			}),
			z.strictObject({
				maxFailureRate: MAX_FAILURE_RATE.exactOptional(),
				minResolutionRate: MIN_RESOLUTION_RATE,
			}),
		])
		.exactOptional(),
	baseline: z
		.strictObject({ minPassRateChange: passRate(PASS_RATE_CHANGE).exactOptional() })
		.exactOptional(),
	pin: z
		.strictObject({
			maxPassRateDrop: passRate(UNIT_INTERVAL).exactOptional(),
			maxEffectDrop: passRate(EFFECT_DROP).exactOptional(),
		})
		.exactOptional(),
}) satisfies z.ZodType<GraderEnforcement>;

function passRate(bounds: Bounds) {
	return z
		.strictObject({ passes: z.int(), per: COUNT })
		.transform(({ passes, per }, { issues }) => {
			const ratio = reduceRatio(passes, per, bounds);
			if (typeof ratio !== 'undefined') return { passes: ratio.numerator, per: ratio.per };
			issues.push({
				code: 'custom',
				input: passes,
				path: ['passes'],
				message: `The pass-rate ratio must be between ${bounds.min} and ${bounds.max}.`,
			});
			return z.NEVER;
		})
		.nullable();
}

const GRADER_SETTINGS_FIELDS = {
	zeroOnFailure: z.boolean().exactOptional(),
	blockOnFailure: z.boolean().exactOptional(),
	enforcement: ENFORCEMENT.exactOptional(),
};

const GRADER_OVERRIDES = z.strictObject(GRADER_SETTINGS_FIELDS);
const JUDGE_OVERRIDES = z.strictObject({ votes: COUNT.exactOptional() });

export type GradingOverrides = z.infer<typeof GroupConfigExport>;
const GroupConfigExport = z.strictObject({
	grader: GRADER_OVERRIDES.exactOptional(),
	judge: JUDGE_OVERRIDES.exactOptional(),
}) satisfies z.ZodType<GroupConfig>;

const CaseFields = {
	triggers: Triggers.prefault({}),
	role: CaseRole,
	grader: GRADER_OVERRIDES.prefault({}),
	judge: JUDGE_OVERRIDES.prefault({}),
	harness: HarnessOverrides.exactOptional(),
};

const RootPrompt = z.strictObject({ ...CaseFields, ...Root });
const ContinuedPrompt = z.strictObject({ ...CaseFields, ...Continued });

/** `after` decides whether a Case starts a conversation or continues the one of another Case. */
export function parsePrompt(attributes: UnknownRecord) {
	return 'after' in attributes ? ContinuedPrompt.parse(attributes) : RootPrompt.parse(attributes);
}

const GraderFields = {
	...GRADER_SETTINGS_FIELDS,
	weight: z.number().min(0).default(1),
};

type JudgeFields = z.infer<typeof JudgeFields>;
export const JudgeFields = z.strictObject({
	...GraderFields,
	votes: COUNT.exactOptional(),
	harness: HarnessOverrides.exactOptional(),
});

export type GradingDefaults = Pick<ConfigExport, 'grader' | 'judge'>;

export interface ComparisonLimit {
	readonly source: string;
	readonly limit: PassRate | null;
}

interface ResolvedGrading {
	readonly zeroOnFailure: boolean;
	readonly blockOnFailure: boolean;
	readonly reliability:
		| {
				readonly policy: 'minPassRate';
				readonly source: string;
				readonly limit: PassRate | null;
		  }
		| {
				readonly policy: 'maxFailureRate';
				readonly source: string;
				readonly limit: FailureRate | null;
		  }
		| null;
	readonly resolution: {
		readonly policy: 'minResolutionRate';
		readonly source: string;
		readonly limit: ResolutionRate | null;
	} | null;
	/** A null entry means the limit has never been declared. */
	readonly comparisons: Readonly<Record<Policy, ComparisonLimit | null>>;
}

export interface JudgeFrontMatter
	extends Required<Except<JudgeFields, 'harness' | keyof GraderSettings>>, ResolvedGrading {}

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
	fields: JudgeFields,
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
	settings: AdapterSettings,
	overrides: OverridesShape,
};

const HarnessFields = {
	id: HarnessId,
	runtime: z.string().min(1),
	version: AdapterFunction,
	start: AdapterFunction,
	...SessionFields,
	scheduling: z
		.strictObject({
			runs: z.enum(['first-then-parallel', 'parallel']),
			votes: z.enum(['first-then-parallel', 'parallel']),
		})
		.exactOptional(),
	voting: z
		.looseObject({
			...SessionFields,
			defaults: AdapterSettings,
			maxRetries: z.int().nonnegative().exactOptional(),
		})
		.exactOptional(),
};

/** A judge harness has the fields of a harness; its own `judge` plays no part. */
const HarnessShape = z.looseObject({
	...HarnessFields,
	judge: z.looseObject(HarnessFields).exactOptional(),
});

const DatabaseShape = z.looseObject({
	id: z.string().min(1),
	settings: AdapterSettings.exactOptional(),
	ddl: AdapterFunction,
	seederOf: AdapterFunction,
	open: AdapterFunction,
});

const HarnessExport = z.custom<Harness>(
	accepts(HarnessShape),
	'Expected a harness, such as `claude()` from `@ascendo/adapter-claude`.',
);

const DatabaseExport = z.custom<DatabaseProvider>(
	accepts(DatabaseShape),
	'Expected a database adapter, such as `DRIZZLE` from `@ascendo/state-drizzle`.',
);

// The programs of one plugin of `dangerouslyDeclaredReads` with the files that running them can read.
export type DeclaredReads = z.infer<typeof DeclaredReads>;
const DeclaredReads = dictionary(z.array(z.string().min(1)).readonly()).readonly();

export type ConfigExport = z.infer<typeof ConfigExport>;
const ConfigExport = z.strictObject({
	harness: z.array(HarnessExport).min(1).readonly(),
	database: DatabaseExport.exactOptional(),
	concurrency: COUNT.default(1),
	judge: z.strictObject({ votes: COUNT.default(1) }).prefault({}),
	grader: GRADER_OVERRIDES.prefault({}).transform(fields =>
		inheritGrader(
			{
				zeroOnFailure: false,
				blockOnFailure: false,
				reliability: null,
				resolution: null,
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
	maxRuns: z.int().min(FULL_MIN_RUNS).default(DEFAULT_MAX_RUNS),
	dangerouslyDeclaredReads: dictionary(DeclaredReads).default(
		() => new Map<string, DeclaredReads>(),
	),
}) satisfies z.ZodType<Except<Config, 'dangerouslyDeclaredReads'>>;

export function inheritGrader<Fields extends GraderSettings>(
	{
		zeroOnFailure,
		blockOnFailure,
		reliability: priorReliability,
		resolution: priorResolution,
		comparisons,
	}: ResolvedGrading,
	{
		zeroOnFailure: zero,
		blockOnFailure: block,
		enforcement: { plugin, baseline, pin } = {},
		...fields
	}: Fields,
	file: string,
) {
	const { minPassRate, maxFailureRate, minResolutionRate } = plugin ?? {};
	let reliability = priorReliability;
	if (typeof minPassRate !== 'undefined') {
		reliability = { policy: 'minPassRate', source: file, limit: minPassRate };
	} else if (typeof maxFailureRate !== 'undefined') {
		reliability = { policy: 'maxFailureRate', source: file, limit: maxFailureRate };
	}

	const resolution =
		typeof minResolutionRate === 'undefined'
			? priorResolution
			: { policy: 'minResolutionRate' as const, source: file, limit: minResolutionRate };
	const minPassRateChange = baseline?.minPassRateChange;
	const { maxPassRateDrop, maxEffectDrop } = pin ?? {};
	return {
		...fields,
		zeroOnFailure: zero ?? zeroOnFailure,
		blockOnFailure: block ?? blockOnFailure,
		reliability,
		resolution,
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

const Fault = z.strictObject({
	attempt: COUNT.exactOptional(),
	error: z.string(),
}) satisfies z.ZodType<FaultContract>;

// Rows use the export name of their table in `+schema.ts`, so that a world names the same identifier as the schema code.
const Rows = dictionary(z.array(Row));

export type ServerWorld = Readonly<z.infer<typeof ServerWorld>>;
const ServerWorld = z.strictObject({
	rows: Rows.default(() => new Map<string, never>()),
	faults: dictionary(z.array(Fault)).default(() => new Map<string, never>()),
});

export type WorldExport = z.infer<typeof WorldExport>;
const WorldExport = dictionary(ServerWorld);

/** The exports of `+schema.ts` by name. A module can also export views, relations, and helpers. */
export type SchemaExports = z.infer<typeof SchemaExports>;
export const SchemaExports = dictionary(z.unknown());

// Preserve the lazy GradeContext. Only the Suite supplies the result.
const CONTEXT = z.custom<GradeContext<Database['handle']>>();
const ASSERTION = z.object({
	sources: z.array(EvidenceSource),
	kind: z.literal('assertion', {
		error: 'Expected an Assertion. Use `threshold` to convert a Metric.',
	}),
	evaluate: z.function({
		input: [CONTEXT],
		output: z.promise(
			z.object({
				...CheckScore.assertion.shape,
				kind: CheckScore.assertion.shape.kind.default('assertion'),
			}),
		),
	}),
});

const METRIC = z.object({
	sources: z.array(EvidenceSource),
	kind: z.literal('metric'),
	evaluate: z.function({
		input: [CONTEXT],
		output: z.promise(
			z.object({
				...CheckScore.metric.shape,
				kind: CheckScore.metric.shape.kind.default('metric'),
			}),
		),
	}),
});

const CHECK = z.discriminatedUnion('kind', [ASSERTION, METRIC]) satisfies z.ZodType<
	Grader['check']
>;

type ParsedGrader = z.infer<typeof GraderExport>;
const GraderExport = z.strictObject({
	...GraderFields,
	cache: z.boolean().default(true),
	check: CHECK,
}) satisfies z.ZodType<Grader>;

export interface GraderExport extends Except<ParsedGrader, keyof GraderSettings>, ResolvedGrading {}

export const ConfigModule = z.object({ default: ConfigExport });
export const GroupConfigModule = z.object({ default: GroupConfigExport });
export const WorldModule = z.object({ default: WorldExport });
export const GraderModule = z.object({ default: GraderExport });
