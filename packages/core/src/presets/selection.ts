import type { EvidenceSource, GradeContext } from '#contract/grade.ts';
import type { Database, ServerName } from '#contract/servers.ts';

type TraceSelector = typeof trace;
export const trace = { kind: 'trace' } as const;
type RuntimeSelector = typeof runtime;
export const runtime = { kind: 'runtime' } as const;
type WorkspaceSelector = typeof workspace;
export const workspace = { kind: 'workspace' } as const;
type DatabasesSelector = typeof databases;
export const databases = { kind: 'databases' } as const;

interface DatabaseSelector {
	readonly kind: 'database';
	readonly server: ServerName;
}

export function database<S extends ServerName>(server: S) {
	return { kind: 'database', server } as const;
}

type Selector =
	| TraceSelector
	| RuntimeSelector
	| WorkspaceSelector
	| DatabasesSelector
	| DatabaseSelector;

export type Selection = Readonly<Record<string, Selector>>;

interface EvidenceValues extends Pick<GradeContext, 'runtime' | 'trace' | 'workspace'> {
	readonly database: Database;
	readonly databases: GradeContext['db'];
}

export type Inputs<S extends Selection> = {
	readonly [K in keyof S as K extends string | number ? K : never]: EvidenceValues[S[K]['kind']];
};

type Binding = readonly [name: string, source: Selector];

export class Bindings<S extends Selection> {
	readonly sources: readonly EvidenceSource[];
	readonly #bindings: readonly Binding[];

	constructor(selection: S) {
		const bindings = Object.entries(selection);
		this.#bindings = bindings;
		const sources = bindings.values().map(([, source]) => source);
		this.sources = bindings.length < 2 ? sources.toArray() : mergeSources(sources);
	}

	bind<T>(evaluate: (inputs: Inputs<S>) => T) {
		return (context: GradeContext) => evaluate(this.#inputs(context));
	}

	/** Fills each binding with the value of its selector. The Runner supplies the Suite's database handles. */
	#inputs(context: GradeContext): Inputs<S>;
	#inputs(context: GradeContext) {
		return Object.fromEntries(
			this.#bindings.values().map(([name, source]) => [name, read(context, source)] as const),
		);
	}
}

function read(context: GradeContext, source: Selector) {
	switch (source.kind) {
		case 'database':
			return context.db.get(source.server);
		case 'databases':
			return context.db;
		case 'runtime':
		case 'trace':
		case 'workspace':
			return context[source.kind];
	}
}

/** Retains the first declaration of each source. Fake Server names distinguish databases. */
export function mergeSources(sources: Iterable<EvidenceSource>) {
	const merged: EvidenceSource[] = [];
	const keys = new Set<string>();
	for (const source of sources) {
		const key = source.kind === 'database' ? `database:${source.server}` : source.kind;
		if (keys.has(key)) continue;
		keys.add(key);
		merged.push(source);
	}
	return merged;
}
