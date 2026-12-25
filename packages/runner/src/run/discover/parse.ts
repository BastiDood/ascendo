import {
	type Config,
	type GroupConfig,
	type PluginReads,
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
import type { Policy } from '@ascendo/reporter';
import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { UnknownRecord } from 'type-fest';
import { z } from 'zod';

import type { Database } from '#run/database.ts';
import { HarnessId } from '#run/harness-id.ts';
import { ROLES } from '#run/role.ts';
import { NO_OVERRIDES } from '#run/settings.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#run/wave.ts';
import { accepts } from '#schema.ts';

import { selectHarnesses, type HarnessSection } from './harnesses.ts';
import { reduceRatio, UNIT_INTERVAL, PASS_RATE_CHANGE, EFFECT_DROP, type Bounds } from './ratio.ts';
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
	selection: HarnessSelection | undefined,
	harnesses: readonly HarnessSection[],
) {
	const ids = new Set(harnesses.values().map(({ id }) => id));
	const selected = selectHarnesses(file, ids, selection?.keys());
	const entries = await Promise.all(
		harnesses.map(async ({ id, overrides }) => {
			const section = selection?.get(id);
			if (typeof section === 'undefined') {
				return [id, NO_OVERRIDES] satisfies [string, AdapterSettings];
			}

			const result = await overrides['~standard'].validate(section);
			if (typeof result.issues === 'undefined') {
				return [id, result.value] satisfies [string, AdapterSettings];
			}
			throw new InvalidOverridesError(file, id, result.issues);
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

const COUNT = z.int().min(1);

const NamedTrigger = z.strictObject({
	plugin: z.string().min(1),
	name: z.string().min(1),
}) satisfies z.ZodType<NamedTrigger>;

// The skills and the agents that the session of a prompt should fire. An empty list expects none. Without a list, nothing checks that kind.
const Triggers = z.strictObject({
	skills: z.array(NamedTrigger).exactOptional(),
	agents: z.array(NamedTrigger).exactOptional(),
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
export type HarnessSelection = z.infer<typeof HarnessSelection>;
const HarnessSelection = HarnessOverrides.transform((sections, { issues }) => {
	if (sections.size > 0) return sections;
	issues.push({
		code: 'custom',
		input: sections,
		message: 'Select at least one Harness or omit `harness` to run all.',
	});
	return z.NEVER;
});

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
	enforcement: ENFORCEMENT.exactOptional(),
};

const GRADER_OVERRIDES = z.strictObject(GRADER_SETTINGS_FIELDS);
const JUDGE_OVERRIDES = z.strictObject({ votes: COUNT.exactOptional() });

export type GradingOverrides = z.infer<typeof GroupConfigExport>;
const GroupConfigExport = z.strictObject({
	grader: GRADER_OVERRIDES.exactOptional(),
	judge: JUDGE_OVERRIDES.exactOptional(),
}) satisfies z.ZodType<GroupConfig>;

/** What a Case and a Turn declare about the Session that answers their prompt. */
const PromptFields = { triggers: Triggers.prefault({}) };

const CaseFields = {
	...PromptFields,
	role: CaseRole,
	grader: GRADER_OVERRIDES.prefault({}),
	judge: JUDGE_OVERRIDES.prefault({}),
	harness: HarnessSelection.exactOptional(),
};

const RootPrompt = z.strictObject({ ...CaseFields, ...Root });
const ContinuedPrompt = z.strictObject({ ...CaseFields, ...Continued });

/** The front matter of a Case. One with `after` continues a Turn. */
export function parsePrompt(attributes: UnknownRecord) {
	return 'after' in attributes ? ContinuedPrompt.parse(attributes) : RootPrompt.parse(attributes);
}

const TurnFields = { ...PromptFields, harness: HarnessOverrides.exactOptional() };
const RootTurn = z.strictObject({ ...TurnFields, ...Root });
const ContinuedTurn = z.strictObject({ ...TurnFields, ...Continued });

/** The front matter of a Turn. One with `after` follows another Turn. */
export function parseTurn(attributes: UnknownRecord) {
	return 'after' in attributes ? ContinuedTurn.parse(attributes) : RootTurn.parse(attributes);
}

const GraderFields = {
	...GRADER_SETTINGS_FIELDS,
	weight: z.number().min(0).default(1),
};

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
			runs: z.enum(['sequential', 'parallel']),
			votes: z.enum(['first-then-parallel', 'parallel']),
		})
		.exactOptional(),
	voting: z.looseObject({ ...SessionFields, defaults: AdapterSettings }).exactOptional(),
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
	isTable: AdapterFunction,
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
const PluginReads = z
	.record(z.string().min(1), z.array(z.string().min(1)).readonly())
	.readonly() satisfies z.ZodType<PluginReads>;

export type ConfigExport = z.infer<typeof ConfigExport>;
const ConfigExport = z.strictObject({
	harness: z.array(HarnessExport).min(1).readonly(),
	database: DatabaseExport.exactOptional(),
	concurrency: COUNT.default(1),
	stopOnRecordingFailure: z.boolean().default(false),
	judge: z.strictObject({ votes: COUNT.default(1) }).prefault({}),
	grader: GRADER_OVERRIDES.prefault({}).transform(fields =>
		inheritGrader(
			{
				zeroOnFailure: false,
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
	maxRuns: COUNT.min(FIRST_WAVE).default(DEFAULT_MAX_RUNS),
	dangerouslyDeclaredReads: z.record(z.string(), PluginReads).readonly().default({}),
}) satisfies z.ZodType<Config>;

export function inheritGrader<Fields extends GraderSettings>(
	{
		zeroOnFailure,
		reliability: priorReliability,
		resolution: priorResolution,
		comparisons,
	}: ResolvedGrading,
	{ zeroOnFailure: zero, enforcement: { plugin, baseline, pin } = {}, ...fields }: Fields,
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
const Rows = z.record(z.string(), z.array(Row));

const ServerWorld = z.strictObject({
	rows: Rows.exactOptional(),
	faults: z.record(z.string(), z.array(Fault)).exactOptional(),
});

export type WorldExport = z.infer<typeof WorldExport>;
const WorldExport = z.record(z.string(), ServerWorld);

// Preserve the lazy GradeContext. Only the Suite supplies the result.
const CONTEXT = z.custom<GradeContext<Database['handle']>>();
const ASSERTION = z.object({
	sources: z.array(EvidenceSource),
	kind: z.literal('assertion', {
		error: 'Expected an Assertion. Use `threshold` to convert a Metric.',
	}),
	evaluate: z.function({
		input: [CONTEXT],
		output: z.promise(z.object({ value: z.boolean().nullable(), rationale: z.string() })),
	}),
});

const METRIC = z.object({
	sources: z.array(EvidenceSource),
	kind: z.literal('metric'),
	evaluate: z.function({
		input: [CONTEXT],
		output: z.promise(
			z.object({ value: z.number().min(0).max(1).nullable(), rationale: z.string() }),
		),
	}),
});

const CHECK = z.discriminatedUnion('kind', [ASSERTION, METRIC]) satisfies z.ZodType<
	Grader['check']
>;

const GraderExport = z.strictObject({
	...GraderFields,
	cache: z.boolean().default(true),
	check: CHECK,
}) satisfies z.ZodType<Grader>;

export interface GraderExport
	extends Omit<z.infer<typeof GraderExport>, keyof GraderSettings>, ResolvedGrading {}

export const ConfigModule = z.object({ default: ConfigExport });
export const GroupConfigModule = z.object({ default: GroupConfigExport });
export const WorldModule = z.object({ default: WorldExport });
export const GraderModule = z.object({ default: GraderExport });

/** Turn assertions have no Case score or Run population. */
export const AssertionModule = z.object({
	default: z.strictObject({ check: ASSERTION, cache: GraderExport.shape.cache }),
});
export const AssertionJudgeFields = JudgeFields.pick({ votes: true, harness: true });
