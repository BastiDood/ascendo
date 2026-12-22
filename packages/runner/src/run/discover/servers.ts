import { AscendoError } from '@ascendo/core';

/** A Suite, Case, or Turn names a server in `session.servers` that `+servers/` does not have. */
export class UnknownServerError extends AscendoError {
	override readonly name = 'UnknownServerError';
	readonly owner: string;
	readonly server: string;

	constructor(owner: string, server: string) {
		super(`${owner} names the server \`${server}\`. \`+servers/\` does not have it.`);
		this.owner = owner;
		this.server = server;
	}
}

interface IdentifiedServer {
	readonly id: string;
}

/** The servers of the suite and the servers that a session gets, both in suite order. */
export interface ServerSelection<Server extends IdentifiedServer> {
	readonly suite: readonly Server[];
	readonly set: readonly Server[];
}

/** A declaration replaces the inherited Server Set. It can select any Fake Server of the Suite. */
export function selectServers<Server extends IdentifiedServer>(
	owner: string,
	inherited: ServerSelection<Server>,
	declared?: readonly string[],
) {
	if (typeof declared === 'undefined') return inherited;

	const { suite } = inherited;
	const known = new Set(suite.values().map(({ id }) => id));
	const unknown = declared.find(id => !known.has(id));
	if (typeof unknown !== 'undefined') throw new UnknownServerError(owner, unknown);

	const own = new Set(declared);
	return {
		suite,
		set: suite.filter(({ id }) => own.has(id)),
	} satisfies ServerSelection<Server>;
}
