import type { JsonObject } from 'type-fest';
import { z } from 'zod';

import { AscendoError } from '#errors.ts';
import { CONDITIONS } from '#run/condition.ts';
import type { RunVersions } from '#run/stale.ts';

/** Ascendo wrote the settings as JSON. A read thus needs no walk of each value. */
const StoredSettings = z.custom<JsonObject>(
	value => typeof value === 'object' && value !== null && !Array.isArray(value),
	'Expected an object.',
);

/** A harness by its ID and the settings that its sessions start from. */
const HarnessSettings = z.strictObject({ harness: z.string(), settings: StoredSettings });

/** The versions that ran the completed sessions of a condition and cast their votes in code unit order. */
const ConditionVersions = z.strictObject({
	run: z.array(z.string()).readonly(),
	judge: z.array(z.string()).readonly(),
}) satisfies z.ZodType<RunVersions>;

const CaseInputs = z.strictObject({
	/** The `caseDefinition` of the case. */
	digest: z.string(),
	/** The plugins that the case loads. */
	plugins: z.array(z.string()).readonly(),
	/** The files of these plugins that the case imports, relative to the project root. */
	shared: z.array(z.string()).readonly(),
});

/** The digests of a plugin under the plugin scope of the harness, which the observations of its runs compare. */
const PluginInputs = z.strictObject({
	/** The files and the entry as the copy has them. */
	full: z.string(),
	/** The surface of the plugin alone before execution spreads over its set. */
	surface: z.string(),
	scope: z.string(),
	executes: z.boolean(),
	/** The digest of each excerpt by its ID, `<plugin>:<part>:<path>`. */
	excerpts: z.record(z.string(), z.string()),
});

/** The inputs of a pin that are known before any run. */
const PlannedInputs = z.strictObject({
	/** The digests of each plugin of the plugin source by name. */
	plugins: z.record(z.string(), PluginInputs),
	run: HarnessSettings,
	/** The definition of each case by case ID. */
	definitions: z.record(z.string(), CaseInputs),
});
export type PlannedInputs = z.infer<typeof PlannedInputs>;

/** What the runs of a condition of a case observed of one plugin of their set and the digests when they ran. */
const PluginObservation = z.strictObject({
	/** Its surface digest in the set after execution spreads over the set. */
	surface: z.string(),
	scope: z.string(),
	/** Each observed excerpt by its ID and `<plugin>:*` with the full digest when a run observed the plugin whole. */
	excerpts: z.record(z.string(), z.string()),
});

/** The union of what the runs of each condition of a case observed by each plugin of its set. */
const CaseObservations = z.record(z.enum(CONDITIONS), z.record(z.string(), PluginObservation));
export type CaseObservations = z.infer<typeof CaseObservations>;

/** What a pin compares besides the scores; every complete `full` report carries it. */
export const PinInputs = z.strictObject({
	...PlannedInputs.shape,
	versions: z.strictObject({ baseline: ConditionVersions, plugin: ConditionVersions }),
	/** The observations of each case by case ID. They cover its completed and errored runs. */
	observed: z.record(z.string(), CaseObservations),
});
export type PinInputs = z.infer<typeof PinInputs>;

/** The version of the pin format. */
export const PIN_VERSION = 2;

/** The completed runs of one condition of one case and the sum of their scores. */
export const PinTally = z
	.strictObject({ runs: z.int().nonnegative(), total: z.number().nonnegative() })
	.check(checkTally);

const TriggerCounts = z
	.array(
		z.strictObject({
			plugin: z.string(),
			kind: z.enum(['skill', 'agent']),
			name: z.string(),
			fired: z.int().nonnegative(),
			firedMean: z.number().exactOptional(),
			skippedMean: z.number().exactOptional(),
		}),
	)
	.readonly();

/** A Pin can compare mean scores even when it lacks the counts behind the diagnostics. */
export const PluginDetails = z.strictObject({
	passes: z.int().nonnegative(),
	finished: z.int().nonnegative(),
	triggers: z.strictObject({ expected: TriggerCounts, unexpected: TriggerCounts }),
});

const GraderTally = z
	.strictObject({
		id: z.string(),
		runs: z.int().positive(),
		total: z.number().nonnegative(),
		passes: z.int().nonnegative(),
	})
	.transform((tally, { issues }) => {
		if (tally.passes <= tally.total && tally.total <= tally.runs) return tally;
		issues.push({ code: 'custom', message: 'Invalid Grader tally.', input: tally });
		return z.NEVER;
	});

export const ConditionGraders = z.array(GraderTally).check(uniqueIds('Grader'));

const GraderTallies = z.strictObject({
	baseline: ConditionGraders,
	plugin: ConditionGraders,
});

const { shape: SharedInputs } = PinInputs.omit({ definitions: true, observed: true });

/** The reference for both Conditions in either Mode. */
export const Pin = z.strictObject({
	...SharedInputs,
	version: z.literal(PIN_VERSION, {
		error: `This version of Ascendo reads only pin format ${PIN_VERSION}. Restore a supported Pin.`,
	}),
	/** The full digest of each plugin of the plugin source by name. */
	plugins: z.record(z.string(), z.string()),
	/** The ID of the pinned report. */
	report: z.string(),
	/** The start of the pinned invocation. */
	startedAt: z.string(),
	cases: z
		.array(
			z.strictObject({
				id: z.string(),
				definition: z.string(),
				baseline: PinTally,
				plugin: z
					.strictObject({
						...PinTally.shape,
						details: PluginDetails.exactOptional(),
					})
					.check(checkTally),
				observed: CaseObservations,
				graders: GraderTallies.exactOptional(),
			}),
		)
		.check(uniqueIds('Case')),
});

export function checkTally({
	value,
	issues,
}: z.core.ParsePayload<{ runs: number; total: number }>) {
	if (value.total > value.runs) {
		issues.push({
			code: 'custom',
			path: ['total'],
			message: 'Total score exceeds completed Runs.',
			input: value.total,
		});
	}
}

/** A lookup by ID must select the same entry regardless of file order. */
export function uniqueIds(kind: 'Case' | 'Grader') {
	return ({ value, issues }: z.core.ParsePayload<readonly { id: string }[]>) => {
		const seen = new Set<string>();

		for (const [index, { id }] of value.entries()) {
			if (seen.has(id)) {
				issues.push({
					code: 'custom',
					path: [index, 'id'],
					message: `Duplicate ${kind} ID: ${id}.`,
					input: id,
				});
				return;
			}

			seen.add(id);
		}
	};
}

export type Pin = z.infer<typeof Pin>;

type Problem = 'selection' | 'missing' | 'mismatch' | 'immutable' | 'syntax' | 'schema';

/** The selection or snapshot that prevented a Pin from being read or retained. */
export class InvalidPinError extends AscendoError {
	override readonly name = 'InvalidPinError';
	readonly file: string;
	readonly problem: Problem;

	constructor(file: string, problem: Problem, options?: ErrorOptions) {
		super(
			`${file} is not a valid Pin. ${messageOf(problem)} Restore it or select a valid Pin.`,
			options,
		);
		this.file = file;
		this.problem = problem;
	}
}

function messageOf(problem: Problem) {
	switch (problem) {
		case 'selection':
			return 'Expected a single Pin filename.';
		case 'missing':
			return 'Missing snapshot.';
		case 'mismatch':
			return 'The Harness, report ID, or timestamp does not match the path.';
		case 'immutable':
			return 'Cannot overwrite an immutable Pin.';
		case 'syntax':
			return 'The snapshot is not valid JSON.';
		case 'schema':
			return 'The snapshot does not match the Pin format.';
	}
}
