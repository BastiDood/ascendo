import { parse, tokTypes, type Token } from 'acorn';

/** The object that holds the tools of a script. */
const TOOLS = 'tools';

/**
 * Whether the rollout records whatever a script of code mode did. A script has no file system. It only calls
 * tools. A use of the tools that names no recorded one can leave no record, such as `write_stdin`, a computed
 * name, or an alias. The same holds for a script that does not parse.
 */
export function isRecorded(script: string) {
	const tokens: Token[] = [];

	try {
		parse(script, { ecmaVersion: 'latest', sourceType: 'module', onToken: tokens });
	} catch (error) {
		if (error instanceof SyntaxError) return false;
		throw error;
	}

	return tokens.every((token, index) => {
		if (token.type !== tokTypes.name) return true;

		const name = textOf(token);
		// An escape such as `\u0074ools` can spell any name.
		if (name.includes('\\')) return false;
		if (name !== TOOLS) return true;

		const dot = tokens[index + 1];
		const tool = tokens[index + 2];
		return dot?.type === tokTypes.dot && typeof tool !== 'undefined' && hasRecord(textOf(tool));
	});

	function textOf({ start, end }: Token) {
		return script.slice(start, end);
	}
}

/** Codex records each shell command and each MCP call with its input. It names an MCP tool `mcp__<server>__<tool>`. */
function hasRecord(tool: string) {
	return tool === 'exec_command' || tool.startsWith('mcp__');
}
