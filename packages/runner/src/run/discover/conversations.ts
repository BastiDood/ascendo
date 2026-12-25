import { AscendoError } from '@ascendo/core';
import { ascending } from 'd3-array';
import type { Writable } from 'type-fest';

import { isPublic } from '#suite/names.ts';

import {
	groupEntries,
	promptFiles,
	type PromptFiles,
	type EntryFile,
	type GroupedFile,
} from './layout.ts';

export interface ConversationFiles {
	readonly id: string;
	readonly world?: string;
	readonly workspace?: string;
	readonly turns: readonly PromptFiles[];
}

interface KeyedTurn {
	readonly id: string;
	readonly conversation: { readonly id: string };
}

/** The key of `continuedTurn`, as `<conversation>/<turn>`. */
export function turnKey({ id, conversation }: KeyedTurn) {
	return referenceOf(conversation.id, id);
}

/** `turns` holds every linked turn of the suite by `turnKey`, which is the reference as written. */
export function continuedTurn<Linked>(
	owner: string,
	turns: ReadonlyMap<string, Linked>,
	reference: string,
) {
	const linked = turns.get(reference);
	if (typeof linked === 'undefined') throw new TurnReferenceError(owner, reference);

	return linked;
}

export interface TurnLink {
	readonly id: string;
	readonly after?: string;
}

export class TurnReferenceError extends AscendoError {
	override readonly name = 'TurnReferenceError';
	readonly reference: string;

	constructor(owner: string, reference: string) {
		super(`${owner} continues \`${reference}\`. It is not a turn.`);
		this.reference = reference;
	}
}

export class TurnCycleError extends AscendoError {
	override readonly name = 'TurnCycleError';
	readonly turns: readonly string[];

	constructor(conversation: string, turns: readonly string[]) {
		super(
			`Conversation \`${conversation}\` has a cycle: ${turns.map(turn => `\`${turn}\``).join(' -> ')}.`,
		);
		this.turns = turns;
	}
}

export function groupConversationFiles(paths: readonly string[]) {
	return groupEntries(conversationFileOf, paths).map(([id, files]) => toConversation(id, files));
}

/** The ID of a conversation is one segment because a turn reference is `<conversation>/<turn>`. */
function conversationFileOf(path: string) {
	const [root, id, role, ...deeper] = path.split('/');
	if (root !== '+conversations' || typeof id === 'undefined' || typeof role === 'undefined') {
		return;
	}
	if (deeper.length > 0) {
		if (!isPublic(role)) return;
		return { id, path, role, name: deeper.join('/') };
	}

	return { id, path, role } satisfies GroupedFile;
}

function toConversation(conversationId: string, files: Iterable<EntryFile>) {
	const turns: PromptFiles[] = [];
	const conversation: Writable<ConversationFiles> = { id: conversationId, turns };
	const grouped = new Map<string, EntryFile[]>();
	for (const { role, path, name } of files) {
		switch (role) {
			case '+world.ts':
				conversation.world = path;
				break;
			case '+workspace':
				conversation.workspace = path;
				break;
			default: {
				if (typeof name === 'undefined') break;

				const entries = grouped.getOrInsertComputed(role, () => []);
				if (name === '+prompt.md') {
					entries.push({ role: name, path });
				} else if (name.startsWith('+graders/')) {
					entries.push({ role: '+graders', name: name.slice('+graders/'.length), path });
				}
			}
		}
	}

	for (const [id, entries] of grouped) turns.push(promptFiles(id, entries, conversationId));
	turns.sort(({ id: a }, { id: b }) => ascending(a, b));
	return conversation;
}

interface TurnTree {
	readonly id: string;
	readonly turns: Iterable<TurnLink>;
}

interface ContinuingCase {
	readonly harness: ReadonlySet<string>;
	/** The Turn that the Case continues as `<conversation>/<turn>`. */
	readonly after?: string | undefined;
}

/**
 * The Harnesses that run each Turn by `turnKey`. A Turn runs wherever a Case continues it at any
 * depth. The linker rejects unknown Turns and cycles. The walk only has to end at them.
 */
export function turnHarnesses(conversations: Iterable<TurnTree>, cases: Iterable<ContinuingCase>) {
	const parents = new Map<string, string | null>();
	for (const { id, turns } of conversations) {
		for (const { id: turn, after } of turns) {
			parents.set(
				referenceOf(id, turn),
				typeof after === 'undefined' ? null : referenceOf(id, after),
			);
		}
	}

	const harnesses = new Map<string, Set<string>>();
	for (const { after, harness } of cases) {
		let turn = after ?? null;
		while (turn !== null) {
			const parent = parents.get(turn);
			if (typeof parent === 'undefined') break;

			const own = harnesses.getOrInsertComputed(turn, () => new Set<string>());
			// An earlier walk already covered every Turn before this one.
			if (harness.isSubsetOf(own)) break;
			for (const id of harness) own.add(id);
			turn = parent;
		}
	}
	return harnesses;
}

type BuildTurn<Link, Linked> = (turn: Link, parent: Linked | undefined) => Linked;

/**
 * The builder receives the built parent, so that no caller resolves a reference again. A turn is
 * built once, however many turns continue it.
 */
export function linkTurns<Link extends TurnLink, Linked>(
	conversation: string,
	build: BuildTurn<Link, Linked>,
	turns: readonly Link[],
) {
	const linker = new TurnLinker(conversation, build, turns);
	return turns.map(turn => linker.visit(turn));
}

class TurnLinker<Link extends TurnLink, Linked> {
	readonly #conversation: string;
	readonly #byId: ReadonlyMap<string, Link>;
	readonly #build: BuildTurn<Link, Linked>;
	readonly #built = new Map<Link, Linked>();
	/** The chain of Turns that the current visit descends through. */
	readonly #visiting: string[] = [];

	constructor(conversation: string, build: BuildTurn<Link, Linked>, turns: Iterable<Link>) {
		this.#conversation = conversation;
		this.#byId = new Map(Iterator.from(turns).map(turn => [turn.id, turn]));
		this.#build = build;
	}

	visit(turn: Link): Linked {
		const known = this.#built.get(turn);
		if (typeof known !== 'undefined') return known;

		const cycle = this.#visiting.indexOf(turn.id);
		if (cycle !== -1) {
			throw new TurnCycleError(this.#conversation, [...this.#visiting.slice(cycle), turn.id]);
		}

		this.#visiting.push(turn.id);
		const parent = this.#parentOf(turn);
		this.#visiting.pop();

		const linked = this.#build(turn, parent);
		this.#built.set(turn, linked);
		return linked;
	}

	#parentOf({ id, after }: Link) {
		if (typeof after === 'undefined') return;

		const parent = this.#byId.get(after);
		if (typeof parent !== 'undefined') return this.visit(parent);

		throw new TurnReferenceError(
			`Turn \`${referenceOf(this.#conversation, id)}\``,
			referenceOf(this.#conversation, after),
		);
	}
}

function referenceOf(conversation: string, turn: string) {
	return `${conversation}/${turn}`;
}
