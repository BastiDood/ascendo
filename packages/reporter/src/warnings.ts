import { AND } from './labels.ts';
import type {
	Cause,
	PessimizationReason,
	RunDisclosure,
	RunPessimization,
	WarningTurn,
} from './schema.ts';

/** A warning of one session of a run about one plugin. */
export interface Warning extends WarningTurn {
	readonly plugin: string;
	/** Each call and each line of an output that caused it. It is empty for a reason that neither causes. */
	readonly causes: Cause[];
}

/** A warning of a run: a session observed a plugin whole for one reason. */
export interface PessimizationWarning extends Warning {
	readonly reason: PessimizationReason;
}

/** One warning for each plugin and reason of each session of a run. Each warning lists its causes in their order. */
export function pessimizationWarnings(pessimized: readonly RunPessimization[]) {
	const warnings = new Map<string, PessimizationWarning>();
	for (const pessimization of pessimized) {
		const { turn, plugin, reason } = pessimization;
		const { causes } = warnings.getOrInsertComputed([turn, plugin, reason].join('\0'), () =>
			typeof turn === 'undefined'
				? { plugin, reason, causes: [] }
				: { turn, plugin, reason, causes: [] },
		);
		if ('cause' in pessimization) causes.push(pessimization.cause);
	}
	return warnings.values();
}

/** A warning of a run: the reuse trusts what `dangerouslyDeclaredReads` declares. */
export interface DisclosureWarning extends Warning {
	/** The declared programs that a session named. It is empty for code that ran without a call. */
	readonly files: readonly string[];
}

/** One warning for each plugin and set of scripts of each session of a run. Each warning lists its causes in their order. */
export function disclosureWarnings(disclosed: readonly RunDisclosure[]) {
	const warnings = new Map<string, DisclosureWarning>();
	for (const disclosure of disclosed) {
		const { turn, plugin } = disclosure;
		const files = disclosure.reason === 'script' ? disclosure.files : [];
		const { causes } = warnings.getOrInsertComputed([turn, plugin, ...files].join('\0'), () =>
			typeof turn === 'undefined'
				? { plugin, files, causes: [] }
				: { turn, plugin, files, causes: [] },
		);
		if (disclosure.reason === 'script') causes.push(disclosure.cause);
	}
	return warnings.values();
}

/** Why a run observed a plugin whole. Every reporter shows this text. Each reporter adds the causes themselves. */
export function pessimizationText({ plugin, reason }: PessimizationWarning) {
	return `${reasonText(plugin, reason)} Any edit of \`${plugin}\` now invalidates this case.`;
}

function reasonText(plugin: string, reason: PessimizationReason) {
	switch (reason) {
		case 'unmapped':
			return `The harness cannot tell whether the session loaded an excerpt of \`${plugin}\`.`;
		case 'unexplained':
			return `The harness cannot tell which files of \`${plugin}\` the prompt, a tool call, or a tool output names.`;
		case 'file':
			return `The prompt, a tool call, or a tool output names a plugin file that is not Markdown. Such a file can run code that reads \`${plugin}\`.`;
		case 'executes':
			return `The session observed an excerpt that runs code. That code can read \`${plugin}\`.`;
		case 'opaque':
			return 'The harness could not account for every tool call of the session.';
	}
}

/**
 * An excerpt as a report shows it: `<plugin>:<path>`. The part of a split file follows in parentheses.
 * `<plugin>:*` stands for the whole plugin. It stays as it is.
 */
export function excerptLabel(id: string) {
	const plugin = id.slice(0, id.indexOf(':'));
	const key = id.slice(plugin.length + 1);
	const end = key.indexOf(':');
	if (end === -1) return id;

	const part = key.slice(0, end);
	const path = key.slice(end + 1);
	return part === 'file' ? `${plugin}:${path}` : `${plugin}:${path} (${part})`;
}

/** Why a run trusted `dangerouslyDeclaredReads`. Every reporter shows this text. Each reporter adds the causes themselves. */
export function disclosureText({ plugin, files }: DisclosureWarning) {
	const [reason, readers] =
		files.length === 0
			? [
					`A hook of \`${plugin}\` or other code that it starts on its own can run in this case.`,
					'this code',
				]
			: [
					`The prompt, a tool call, or a tool output named ${AND.format(files.map(file => `\`${file}\``))} of \`${plugin}\`.`,
					files.length === 1 ? 'this program' : 'these programs',
				];
	return `${reason} The reuse of this case trusts that \`dangerouslyDeclaredReads\` lists every file that ${readers} can read. An edit of a file that the declaration misses can cause Ascendo to reuse outdated evidence.`;
}
