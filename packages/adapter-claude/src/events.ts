import type { HookEvent } from '@anthropic-ai/claude-agent-sdk';

/**
 * How a session learns that Claude Code ran the hooks of an event. The `stream` has a message for each
 * hook. A `callback` of the session gets the event instead. Live probes confirmed both. The SDK claims
 * that the stream reports every event. The probes show otherwise. A hook of an `unknown` event counts in
 * every session: either nothing reported it or no probe has triggered it. A new version of the SDK can
 * add an event. The type then fails until this table lists it.
 */
const REPORTS = {
	ConfigChange: 'unknown',
	CwdChanged: 'unknown',
	DirectoryAdded: 'unknown',
	Elicitation: 'unknown',
	ElicitationResult: 'unknown',
	FileChanged: 'unknown',
	/** It ran without a report. */
	InstructionsLoaded: 'unknown',
	Interrupt: 'callback',
	MessageDisplay: 'stream',
	Notification: 'unknown',
	PermissionDenied: 'stream',
	PermissionRequest: 'stream',
	PostCompact: 'callback',
	PostModelSwitch: 'stream',
	PostToolBatch: 'stream',
	PostToolUse: 'stream',
	PostToolUseFailure: 'stream',
	PreCompact: 'callback',
	PreModelSwitch: 'stream',
	PreSkillShellCommand: 'stream',
	PreToolUse: 'stream',
	/** It ran without a report. */
	SessionEnd: 'unknown',
	SessionStart: 'stream',
	Setup: 'unknown',
	Stop: 'stream',
	StopFailure: 'callback',
	SubagentStart: 'stream',
	SubagentStop: 'stream',
	TaskCompleted: 'unknown',
	TaskCreated: 'unknown',
	TeammateIdle: 'unknown',
	UserPromptExpansion: 'stream',
	UserPromptSubmit: 'stream',
	WorktreeCreate: 'unknown',
	WorktreeRemove: 'unknown',
} as const satisfies Record<HookEvent, 'callback' | 'stream' | 'unknown'>;

/** The events whose input holds a call that no message shows. */
const CALLS = [
	'PostToolUse',
	'PostToolUseFailure',
	'PreSkillShellCommand',
	'PreToolUse',
] as const satisfies readonly HookEvent[];

/** The events that name an agent or a skill that no message names. */
const NAMES = ['SubagentStart', 'UserPromptExpansion'] as const satisfies readonly HookEvent[];

const reports = new Map<string, string>(Object.entries(REPORTS));

/** The events for which a session registers a callback. */
export const WATCHED: ReadonlySet<string> = new Set([
	...CALLS,
	...NAMES,
	...reports.keys().filter(event => reports.get(event) === 'callback'),
]);

/** Whether the log of a session tells that the hooks of the event ran. */
export function isReported(event: string) {
	const report = reports.get(event);
	return typeof report !== 'undefined' && report !== 'unknown';
}

/** What the input of a callback adds to the records of the session. */
export function roleOf(event: string) {
	if (CALLS.some(call => call === event)) return 'call';
	return reports.get(event) === 'callback' ? 'report' : 'name';
}
