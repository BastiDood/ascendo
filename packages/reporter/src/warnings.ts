import { AND } from './labels.ts';
import type { Cause, Disclosure, Pessimization, PessimizationReason } from './schema.ts';

/** A warning of one session about one plugin. */
export interface Warning {
	readonly plugin: string;
	/** Each call and each line of an output that caused it. It is empty for a reason that neither causes. */
	readonly causes: Cause[];
}

/** A session observed a plugin whole for one reason. */
export interface PessimizationWarning extends Warning {
	readonly reason: PessimizationReason;
}

/** One warning for each plugin and reason of a session. Each warning lists its causes in their order. */
export function pessimizationWarnings(pessimized: Iterable<Pessimization>) {
	const warnings = new Map<string, PessimizationWarning>();
	for (const pessimization of pessimized) {
		const { plugin, reason } = pessimization;
		const { causes } = warnings.getOrInsertComputed(`${plugin}\0${reason}`, () => ({
			plugin,
			reason,
			causes: [],
		}));
		if ('cause' in pessimization) causes.push(pessimization.cause);
	}
	return warnings.values();
}

/** The reuse of a session trusts what `dangerouslyDeclaredReads` declares. */
export interface DisclosureWarning extends Warning {
	/** The declared programs that a session named. It is empty for code that ran without a call. */
	readonly files: readonly string[];
}

/** One warning for each plugin and set of scripts of a session. Each warning lists its causes in their order. */
export function disclosureWarnings(disclosed: Iterable<Disclosure>) {
	const warnings = new Map<string, DisclosureWarning>();
	for (const disclosure of disclosed) {
		const { plugin } = disclosure;
		const files = disclosure.reason === 'script' ? disclosure.files : [];
		const { causes } = warnings.getOrInsertComputed([plugin, ...files].join('\0'), () => ({
			plugin,
			files,
			causes: [],
		}));
		if (disclosure.reason === 'script') causes.push(disclosure.cause);
	}
	return warnings.values();
}

/** Why a session observed a plugin whole. Every reporter shows this text. Each reporter adds the causes themselves. */
export function pessimizationText({
	plugin,
	reason,
}: Pick<PessimizationWarning, 'plugin' | 'reason'>) {
	return `${reasonText(reason)} Ascendo cannot reuse this session if you change any file in \`${plugin}\`.`;
}

function reasonText(reason: PessimizationReason) {
	switch (reason) {
		case 'unmapped':
			return 'Ascendo could not identify a skill or agent by name.';
		case 'unexplained':
			return 'Ascendo could not tell which plugin files this session may have used.';
		case 'file':
			return 'This session referenced a non-Markdown file that could run code and read other plugin files.';
		case 'executes':
			return 'This session loaded plugin content that can run code and read other plugin files.';
		case 'opaque':
			return 'Ascendo could not verify all tool calls in this session.';
	}
}

/** A dependency as a report shows it: `<plugin>:<path>`. `<plugin>:*` stands for the whole plugin. It stays as it is. */
export function dependencyLabel(id: string) {
	const kind = id.indexOf(':');
	const path = id.indexOf(':', kind + 1);
	return path === -1 ? id : `${id.slice(0, kind)}:${id.slice(path + 1)}`;
}

/** Why a session trusts `dangerouslyDeclaredReads`. Every reporter shows this text. Each reporter adds the causes themselves. */
export function disclosureText({ plugin, files }: Pick<DisclosureWarning, 'plugin' | 'files'>) {
	const [reason, readers] =
		files.length === 0
			? [`Plugin \`${plugin}\` can run hooks or other code automatically.`, 'this code']
			: [
					`This session referenced ${AND.format(files.map(file => `\`${file}\``))} in \`${plugin}\`.`,
					files.length === 1 ? 'this program' : 'these programs',
				];
	return `${reason} Check that \`dangerouslyDeclaredReads\` lists every plugin file ${readers} can access. If you change an unlisted file, Ascendo may reuse outdated evidence.`;
}
