import type {
	AgentMessageStep,
	CompactionStep,
	InputStep,
	Order,
	ReceivedAttachmentStep,
	ReplyStep,
	SystemStep,
	ThinkingStep,
	ToolStep,
	WrittenAttachmentStep,
} from '@ascendo/core';
import type { Except, Writable } from 'type-fest';

/** A step whose place is still open. */
interface Unplaced {
	readonly order: Writable<Order>;
}

export interface ToolDraft extends Except<Writable<ToolStep>, 'order'>, Unplaced {}
export interface ReplyDraft extends Except<Writable<ReplyStep>, 'order'>, Unplaced {}
interface InputDraft extends Except<Writable<InputStep>, 'order'>, Unplaced {}
interface SystemDraft extends Except<Writable<SystemStep>, 'order'>, Unplaced {}
interface AgentMessageDraft extends Except<Writable<AgentMessageStep>, 'order'>, Unplaced {}
interface ThinkingDraft extends Except<Writable<ThinkingStep>, 'order'>, Unplaced {}
interface WrittenAttachmentDraft
	extends Except<Writable<WrittenAttachmentStep>, 'order'>, Unplaced {}
interface ReceivedAttachmentDraft
	extends Except<Writable<ReceivedAttachmentStep>, 'order'>, Unplaced {}
interface CompactionDraft extends Except<Writable<CompactionStep>, 'order'>, Unplaced {}

export type StepDraft =
	| ToolDraft
	| ReplyDraft
	| InputDraft
	| SystemDraft
	| AgentMessageDraft
	| ThinkingDraft
	| WrittenAttachmentDraft
	| ReceivedAttachmentDraft
	| CompactionDraft;
