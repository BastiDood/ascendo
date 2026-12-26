import {
	locationsOf,
	replacingLocations,
	restoringMachine,
	type Locations,
	type Machine,
	type PathMap,
} from '@ascendo/adapter/locations';
import type { PluginRoot } from '@ascendo/core/harness';

import type { SessionPaths } from '#run/conversation/homes.ts';

import { OPEN, searchesOf, withoutNames, type MachineNames, type NameSearch } from './names.ts';

export { machineNames } from './names.ts';

/**
 * Hides the directories and the names of the machine in everything that a session wrote. A path can
 * contain the name of the user. The locations thus go first.
 */
export class Redaction {
	readonly directories: PathMap;
	readonly #searches: readonly NameSearch[];

	constructor(locations: Locations, machine: Machine, names: MachineNames) {
		this.directories = replacingLocations(locations, machine);
		this.#searches = searchesOf(names);
	}

	readonly identifiers = (text: string) => withoutNames(text, this.#searches);
	readonly scrub = (text: string) => this.identifiers(this.directories(text));
}

/** What the Sessions of one harness must hide of this machine and its user. */
export class Privacy {
	/** Puts the directories and the names of the user back into a stored text. */
	readonly restore: PathMap;
	/** The temporary directory of the Invocation. */
	readonly #invocation: string;
	readonly #machine: Machine;
	readonly #names: MachineNames;

	/** `machine` spells paths like the harness. */
	constructor(invocation: string, machine: Machine, names: MachineNames) {
		this.restore = restoring(machine, names);
		this.#invocation = invocation;
		this.#machine = machine;
		this.#names = names;
	}

	/** Hides the directories of one session with those of the machine. */
	redaction(
		{ cwd, home, state }: Pick<SessionPaths, 'cwd' | 'home' | 'state'>,
		plugins: readonly PluginRoot[],
	) {
		const locations = locationsOf(
			{ invocation: this.#invocation, cwd, home, state },
			this.#machine.spell,
			plugins,
		);
		return new Redaction(locations, this.#machine, this.#names);
	}
}

/** Gives stored JSON the directories and the names of the user who reads it. */
export function restoring(machine: Machine, names: MachineNames) {
	const restore = restoringMachine(machine);
	const forms = searchesOf(names).flatMap(({ forms }) =>
		forms.map(({ placeholder, name }) => ({
			placeholder,
			json: JSON.stringify(name).slice(1, -1),
		})),
	);
	return (text =>
		text.includes(OPEN)
			? forms.reduce(
					(read, { placeholder, json }) => read.replaceAll(placeholder, json),
					restore(text),
				)
			: text) satisfies PathMap;
}
