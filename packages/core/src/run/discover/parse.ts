import type { StandardSchemaV1 } from '@standard-schema/spec';
import type { JsonObject } from 'type-fest';
import { z } from 'zod';

import { Row, type DatabaseAdapter } from '#adapter/database.ts';
import type { Harness } from '#adapter/harness.ts';
import type { Config, ReadsEntry } from '#contract/config.ts';
import type { FailureSettings, GradeContext, Grader } from '#contract/grade.ts';
import type { Fault as FaultContract } from '#contract/world.ts';
import { AscendoError } from '#errors.ts';
import { parseScore } from '#run/grade/score.ts';
import { ROLES } from '#run/role.ts';
import { DEFAULT_MAX_RUNS, FIRST_WAVE } from '#run/wave.ts';
import { accepts } from '#schema.ts';

import { selectHarnesses } from './harnesses.ts';
import type { NamedTrigger } from './triggers.ts';

export class InvalidSuiteFileError extends AscendoError {
	override readonly name = 'InvalidSuiteFileError';
	readonly file: string;

	constructor(file: string, cause: unknown) {
		super(`${file} is invalid.`, { cause });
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
				? `- harness.${harness}: ${message}`
				: `- harness.${harness}.${where}: ${message}`;
		});
		super([`${file} has invalid settings for ${harness}:`, ...lines].join('\n'));
		this.file = file;
		this.harness = harness;
	}
}

/** A Case selects Harnesses by list or map. Only a map supplies overrides. */
export async function resolveHarnesses(
	selection: HarnessSelection | undefined,
	harnesses: readonly Pick<Harness, 'id' | 'overrides'>[],
	file: string,
) {
	const ids = new Set(harnesses.map(({ id }) => id));
	const selected = selectHarnesses(
		file,
		selection instanceof Map ? selection.keys() : selection,
		ids,
	);
	const entries = await Promise.all(
		harnesses.map(async ({ id, overrides }) => {
			if (!(selection instanceof Map) || !selection.has(id)) {
				return [id, {}] satisfies [string, JsonObject];
			}
			const result = await overrides['~standard'].validate(selection.get(id));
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

/** The ID names directories. It must thus be a plain name on every file system. */
const HarnessId = z.string().regex(/^[a-z0-9]+(?:-[a-z0-9]+)*$/v);
// Keep every authored ID for lookup. A Zod record silently drops `__proto__`.
const HarnessOverrides = z.preprocess(
	value => {
		return typeof value !== 'object' || value === null || Array.isArray(value)
			? value
			: new Map(Object.entries(value));
	},
	z.map(z.string(), z.record(z.string(), z.json())),
);
const HarnessSelection = z.union([
	z.array(z.string().min(1)).min(1),
	HarnessOverrides.transform((sections, { issues }) => {
		if (sections.size > 0) return sections;
		issues.push({
			code: 'custom',
			input: sections,
			message: 'Select at least one Harness or omit harness to run all.',
		});
		return z.NEVER;
	}),
]);
export type HarnessSelection = z.infer<typeof HarnessSelection>;

// The plugins that a session loads together by the names of the plugin source.
const PluginSet = z.array(z.string().min(1)).min(1);

// The IDs of the fake servers that a session gets. An empty set gives it none.
const ServerSet = z.array(z.string().min(1));

// A root session continues no turn.
const NoTurn = z.never().exactOptional();

// A session that continues a turn takes these keys from the turn.
const InheritedPlugins = z
	.never({ error: 'A session that continues a turn inherits plugins from the turn.' })
	.exactOptional();
const InheritedServers = z
	.never({ error: 'A session that continues a turn inherits servers from the turn.' })
	.exactOptional();

const FailureOverrides = {
	zeroOnFailure: z.boolean().exactOptional(),
	propagateOnFailure: z.boolean().exactOptional(),
};

const CaseFields = {
	...FailureOverrides,
	role: CaseRole,
	votes: Count.exactOptional(),
	triggers: Triggers.prefault({}),
	harness: HarnessSelection.exactOptional(),
};

export const PromptFrontMatter = z.union([
	z.strictObject({
		...CaseFields,
		after: NoTurn,
		plugins: PluginSet.exactOptional(),
		servers: ServerSet.exactOptional(),
	}),
	z.strictObject({
		...CaseFields,
		// A turn of a conversation, as `<conversation>/<turn>`. That is also the key of the turn.
		after: z.string(),
		plugins: InheritedPlugins,
		servers: InheritedServers,
	}),
]);

export const TurnFrontMatter = z.union([
	z.strictObject({
		after: NoTurn,
		harness: HarnessOverrides.exactOptional(),
		plugins: PluginSet.exactOptional(),
		servers: ServerSet.exactOptional(),
	}),
	z.strictObject({
		harness: HarnessOverrides.exactOptional(),
		after: z.string(),
		plugins: InheritedPlugins,
		servers: InheritedServers,
	}),
]);

const GraderFields = {
	...FailureOverrides,
	weight: z.number().min(0).default(1),
};

export const JudgeFields = z.strictObject({
	...GraderFields,
	votes: Count.exactOptional(),
	harness: HarnessOverrides.exactOptional(),
});

export interface GradingDefaults extends FailureSettings {
	readonly votes: number;
}

export type JudgeFrontMatter = Required<Omit<z.infer<typeof JudgeFields>, 'harness'>>;

/** Cases and Judges also inherit a Vote count. Code Graders never vote. */
export function inheritGrading<Fields extends Partial<GradingDefaults>>(
	parent: GradingDefaults,
	fields: Fields,
) {
	const votes = fields.votes ?? parent.votes;
	return { ...inheritFailures(parent, fields), votes };
}

export function inheritFailures<Fields extends Partial<FailureSettings>>(
	{ zeroOnFailure, propagateOnFailure }: FailureSettings,
	fields: Fields,
) {
	return {
		...fields,
		zeroOnFailure: fields.zeroOnFailure ?? zeroOnFailure,
		propagateOnFailure: fields.propagateOnFailure ?? propagateOnFailure,
	};
}

// An adapter is a plain object of functions, which `z.custom` keeps as it is.
const AdapterFunction = z.custom(value => typeof value === 'function', 'Expected a function.');

// `overrides` only needs to validate. It need not convert to JSON Schema.
const OverridesShape = z.looseObject({
	'~standard': z.looseObject({ version: z.literal(1), validate: AdapterFunction }),
});

const SessionFields = {
	settings: z.record(z.string(), z.json()),
	overrides: OverridesShape,
};

const HarnessFields = {
	id: HarnessId,
	version: AdapterFunction,
	start: AdapterFunction,
	...SessionFields,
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
	'Expected a harness, such as claude({ model }) from @ascendo/adapter-claude.',
);

const DatabaseExport = z.custom<DatabaseAdapter>(
	accepts(DatabaseShape),
	'Expected a database adapter, such as DRIZZLE from @ascendo/state-drizzle.',
);

// The scripts that an entry of `dangerouslyDeclaredReads` selects and the files that running them can read.
const ReadsEntry = z
	.strictObject({
		files: z.array(z.string().min(1)).min(1).readonly(),
		reads: z.array(z.string().min(1)).readonly(),
	})
	.readonly() satisfies z.ZodType<ReadsEntry>;

const ConfigExport = z.strictObject({
	harness: z.union([HarnessExport, z.array(HarnessExport).min(1)]),
	database: DatabaseExport.exactOptional(),
	concurrency: Count.default(1),
	votes: Count.default(3),
	zeroOnFailure: z.boolean().default(false),
	propagateOnFailure: z.boolean().default(false),
	servers: ServerSet.exactOptional(),
	maxRuns: Count.min(FIRST_WAVE).default(DEFAULT_MAX_RUNS),
	plugins: PluginSet.exactOptional(),
	dangerouslyDeclaredReads: z
		.record(z.string(), z.array(ReadsEntry).min(1).readonly())
		.readonly()
		.default({}),
}) satisfies z.ZodType<Config>;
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
	cache: z.boolean().default(false),
	// The same holds for the score of a grader. A score that the grader returns at once parses too.
	check: z.function({
		input: [z.custom<GradeContext>()],
		output: z.promise(z.unknown().transform(parseScore)),
	}),
}) satisfies z.ZodType<Grader>;
export type GraderExport = Required<z.infer<typeof GraderExport>>;

export const ConfigModule = z.object({ default: ConfigExport });
export const WorldModule = z.object({ default: WorldExport });
export const GraderModule = z.object({ default: GraderExport });
