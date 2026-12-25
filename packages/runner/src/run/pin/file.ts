import { AscendoError } from '@ascendo/core';
import {
	CaseObservations,
	GraderTallies,
	PinInputs,
	PinTally,
	PluginDetails,
	TurnDetails,
	checkTally,
	uniqueIds,
} from '@ascendo/reporter';
import { z } from 'zod';

export {
	CaseObservations,
	ConditionGraders,
	PinInputs,
	PinTally,
	PluginDetails,
	checkTally,
	uniqueIds,
	type PlannedInputs,
} from '@ascendo/reporter';

/** The version of the pin format. */
export const PIN_VERSION = 5;

const { shape: SharedInputs } = PinInputs.omit({
	definitions: true,
	observed: true,
	turns: true,
});

export type Pin = z.infer<typeof Pin>;
/** The reference for both Conditions in either Mode. */
export const Pin = z.strictObject({
	...SharedInputs,
	version: z.literal(PIN_VERSION, {
		error: `This version of Ascendo reads only pin format \`${PIN_VERSION}\`. Restore a supported Pin.`,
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
	turns: z
		.array(z.strictObject({ id: z.string(), definition: z.string(), ...TurnDetails.shape }))
		.check(uniqueIds('Turn')),
});

type Problem = 'selection' | 'missing' | 'mismatch' | 'immutable' | 'syntax' | 'schema';

/** The selection or snapshot that prevented a Pin from being read or retained. */
export class InvalidPinError extends AscendoError {
	override readonly name = 'InvalidPinError';
	readonly file: string;
	readonly problem: Problem;

	constructor(file: string, problem: Problem, options?: ErrorOptions) {
		super(
			`\`${file}\` is not a valid Pin. ${messageOf(problem)} Restore it or select a valid Pin.`,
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
