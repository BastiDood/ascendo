import {
	PARTS,
	type HarnessVersions,
	type Part,
	type PinConflict,
	type Settings,
	type StaleRuns,
	type Trigger,
} from './schema.ts';

export function triggerName({ plugin, kind, name }: Trigger) {
	return `${triggerKind(kind)}(${plugin}:${name})`;
}

function triggerKind(kind: Trigger['kind']) {
	switch (kind) {
		case 'skill':
			return 'Skill';
		case 'agent':
			return 'Agent';
		case 'file':
			return 'File';
	}
}

/** The sentence of a warning about affected runs as every reporter shows it. */
export function staleText(
	{ condition, stale, finished, versions }: StaleRuns,
	{ settings, versions: current }: Staleness,
) {
	const parts: string[] = [];
	for (const part of PARTS) {
		const others = versions[part];
		if (others.length > 0) {
			const { harness } = settings[part];
			const versions = others.map(version => `\`${version}\``).join(', ');
			parts.push(
				`${partLabel(part)} of \`${harness}\` ${versions}, now \`${current[part]}\``,
			);
		}
	}
	return `${stale} of ${finished} ${condition} runs have a Version Mismatch (${parts.join('; ')}).`;
}

export function partLabel(part: Part) {
	switch (part) {
		case 'run':
			return 'sessions';
		case 'judge':
			return 'votes';
	}
}

/** The current versions of a report and the harnesses that have them. */
interface Staleness {
	readonly settings: Pick<Settings, 'run' | 'judge'>;
	readonly versions: HarnessVersions;
}

export function pinConflictText({ harness, report, file, cases, plugins, shared }: PinConflict) {
	const names = AND.format(quoted(plugins));
	const lines = [
		`Cases and plugins both changed since pin \`${shortReportId(report)}\` of \`${harness}\`.`,
		`The pin cannot compare: ${quoted(cases).join(', ')}.`,
		`A regression of ${OR.format(quoted(plugins))} in these cases would go unnoticed.`,
		'A case changes with its files, its imports, its fake servers, and the judge settings.',
	];
	if (shared.length > 0) {
		lines.push(
			'',
			`Both a plugin and these cases use ${AND.format(quoted(shared))}, so that every edit there changes both:`,
			'  - If only the suite needs the file, ignore it in `.ascignore`.',
			'  - If the plugin needs the file, do not import it in the suite.',
		);
	}
	lines.push(
		'',
		'Update Cases before Plugins:',
		`  1. Restore the pinned version of ${names}.`,
		`  2. Run \`asc run full\` then \`asc pin set ${harness} <report-id>\`.`,
		'  3. Reapply the plugin changes and run `asc run full` again.',
		'',
		`To accept a new reference, remove \`${file}\` and run \`asc pin set ${harness} <report-id>\`.`,
	);
	return lines.join('\n');
}

/** The length of the report ID shown by reporters. */
const SHORT_LENGTH = 8;

export function shortReportId(id: string) {
	return id.slice(0, SHORT_LENGTH);
}

function quoted(names: readonly string[]) {
	return names.map(name => `\`${name}\``);
}

export const AND = new Intl.ListFormat('en', { type: 'conjunction' });
const OR = new Intl.ListFormat('en', { type: 'disjunction' });
