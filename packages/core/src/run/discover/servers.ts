import { AscendoError } from '#errors.ts';

/** A case or a root turn names a server in `servers` that `+servers/` does not have. */
export class UnknownServerError extends AscendoError {
	override readonly name = 'UnknownServerError';
	readonly owner: string;
	readonly server: string;

	constructor(owner: string, server: string) {
		super(`${owner} names the server ${server}, which +servers/ does not have.`);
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

/** The servers that the sessions of `owner` get; every server of the suite when it declares none. */
export function selectServers<Server extends IdentifiedServer>(
	owner: string,
	declared: readonly string[] | undefined,
	suite: readonly Server[],
) {
	if (typeof declared === 'undefined') {
		return { suite, set: suite } satisfies ServerSelection<Server>;
	}

	const known = new Set(suite.map(({ id }) => id));
	const unknown = declared.find(id => !known.has(id));
	if (typeof unknown !== 'undefined') throw new UnknownServerError(owner, unknown);

	const own = new Set(declared);
	return {
		suite,
		set: suite.filter(({ id }) => own.has(id)),
	} satisfies ServerSelection<Server>;
}
