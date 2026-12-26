import type { PathMap } from '@ascendo/adapter/locations';

import type { Cause, Disclosure, Observed, Pessimization } from './observe/index.ts';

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
