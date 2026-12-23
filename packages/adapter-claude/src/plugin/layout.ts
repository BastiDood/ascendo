/** The plugin layout of the Claude Code that `@anthropic-ai/claude-agent-sdk` bundles. Recheck every value when the lockfile moves that package. */

/** The manifest of a plugin. It names the plugin when the plugin has no marketplace entry. */
export const MANIFEST = '.claude-plugin/plugin.json';
/** The settings of a plugin. Claude Code reads only `agent` and `subagentStatusLine` from it. */
export const SETTINGS = 'settings.json';

export const SKILLS = 'skills';
export const COMMANDS = 'commands';
export const AGENTS = 'agents';
export const MARKDOWN = '.md';
/** The file of a skill directory. Below `commands/`, Claude Code matches it in any letter case. */
export const SKILL_FILE = 'SKILL.md';
/** The most distinct names that Claude Code preloads into an agent. */
export const PRELOAD_LIMIT = 32;

/** The plugin root as a path of the `skills` key. */
export const ROOT = '.';
/** The prefix of every other path that a declaration names. */
export const RELATIVE = './';
/** The key of a marketplace entry that names the plugin directory. It names no component. */
export const SOURCE = 'source';

/** The file that names the language servers of a plugin. Monitors never start under the Agent SDK. */
export const LSP_FILE = '.lsp.json';
/** The directory of a plugin that joins the `PATH` of every shell. */
export const PROGRAMS = 'bin';
/**
 * The keys of a declaration that start code or load content into every session. `lspServers` starts
 * processes. `settings` can load the body of an agent. A new version of Claude Code can add another such
 * key. It stays unnoticed until this list names it. Recheck the keys when the lockfile moves the harness.
 */
export const STARTING_KEYS = ['lspServers', 'settings'];

/**
 * Files at or below these paths Claude Code reads on its own into every session. `bin/` and
 * the components of `skills/`, `commands/`, and `agents/` are not among them. The paths match in
 * any letter case. Every path that a manifest names joins them.
 */
export const LOADED_PATHS = [
	'.claude-plugin',
	'plugin.json',
	SETTINGS,
	'.mcp.json',
	LSP_FILE,
	'hooks',
	'monitors',
	'output-styles',
	'themes',
	'workflows',
];

/** The shell spellings of the plugin root and the skill directory. Claude Code exports neither to the shell of the agent. */
export const ROOTS = [
	`\${CLAUDE_PLUGIN_ROOT}`,
	'$CLAUDE_PLUGIN_ROOT',
	'%CLAUDE_PLUGIN_ROOT%',
	'$env:CLAUDE_PLUGIN_ROOT',
	`\${CLAUDE_SKILL_DIR}`,
	'$CLAUDE_SKILL_DIR',
	'%CLAUDE_SKILL_DIR%',
	'$env:CLAUDE_SKILL_DIR',
].map(marker => ({ marker, path: '' }));

/** A manifest that Claude Code reads. It matches in any letter case. */
export function isManifest(path: string) {
	switch (path.toLowerCase()) {
		case MANIFEST:
		case 'plugin.json':
			return true;
		default:
			return false;
	}
}
