import { AscendoError, type Grader } from '@ascendo/core';

/** A Suite or a Case names a server in `session.servers` that `+servers/` does not have. */
export class UnknownServerError extends AscendoError {
	override readonly name = 'UnknownServerError';
	readonly owner: string;
	readonly server: string;

	constructor(owner: string, server: string) {
		super(
			`${owner} references server \`${server}\`. Ascendo could not find it in \`+servers/\`.`,
		);
		this.owner = owner;
		this.server = server;
	}
}

export class GraderServerError extends AscendoError {
	override readonly name = 'GraderServerError';
	readonly owner: string;
	readonly grader: string;
	readonly server: string;

	constructor({
		owner,
		grader,
		server,
	}: {
		readonly owner: string;
		readonly grader: string;
		readonly server: string;
	}) {
		super(
			`Grader \`${grader}\` requires Fake Server \`${server}\` outside the Server Set of ${owner}.`,
		);
		this.owner = owner;
		this.grader = grader;
		this.server = server;
	}
}

interface IdentifiedServer {
	readonly id: string;
}

interface GradedSubject {
	readonly graders: readonly { readonly id: string; readonly grader: Pick<Grader, 'check'> }[];
	readonly world: readonly { readonly server: IdentifiedServer }[];
}

/** The linked World includes exactly the Fake Servers of the effective Server Set. */
export function checkGraderDatabases(owner: string, { graders, world }: GradedSubject) {
	for (const { id, grader } of graders) {
		for (const source of grader.check.sources) {
			if (source.kind !== 'database') continue;

			const { server: name } = source;
			if (world.some(({ server }) => server.id === name)) continue;

			throw new GraderServerError({ owner, grader: id, server: name });
		}
	}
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
