import type { Cause, Disclosure, Observed, Pessimization } from '#run/observe/index.ts';

export {
	locationsOf,
	replacingLocations,
	restoringMachine,
	type Locations,
	type Machine,
} from '@ascendo/adapter/locations';

/**
 * Replaces directories in a text. Every writer of the Store hides those of the session and of the user
 * behind placeholders. Every reader puts those of its own user back.
 */
export type PathMap = (text: string) => string;

/**
 * The pessimizations and the disclosures with the text of each cause scrubbed of the locations. A
 * call can hold a path that it escapes itself, such as one in a string of a script. Scrub each
 * distinct cause before serializing the metadata.
 */
export function scrubbedCauses(
	{ pessimized, disclosed }: Pick<Observed, 'pessimized' | 'disclosed'>,
	scrub: PathMap,
) {
	// A cause that pessimizes every plugin repeats once per plugin. Each distinct text is scrubbed once.
	const texts = new Map<string, string>();
	const scrubbed = {
		pessimized: new Array<Pessimization>(),
		disclosed: new Array<Disclosure>(),
	};
	for (const pessimization of pessimized) {
		scrubbed.pessimized.push(
			'cause' in pessimization
				? { ...pessimization, cause: scrubbedCause(pessimization.cause) }
				: pessimization,
		);
	}

	for (const disclosure of disclosed) {
		scrubbed.disclosed.push(
			'cause' in disclosure
				? { ...disclosure, cause: scrubbedCause(disclosure.cause) }
				: disclosure,
		);
	}
	return scrubbed;

	function scrubbedCause({ kind, text }: Cause) {
		return {
			kind,
			text: texts.getOrInsertComputed(text, scrub.bind(null, text)),
		};
	}
}
