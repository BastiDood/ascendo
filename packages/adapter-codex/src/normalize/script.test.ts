import { expect, test } from 'vitest';

import { isRecorded } from './script.ts';

test.for([
	[
		'shell commands and MCP tools',
		'await tools.exec_command({ cmd }); await tools.mcp__library__lookup({ code });',
	],
	['a call within a template', `text(\`\${(await tools.exec_command({ cmd })).output}\`);`],
	['a call on the next line', 'await tools\n\t// Read the codes.\n\t.exec_command({ cmd });'],
	[
		'the word in a string and in a comment',
		'// Use tools.write_stdin?\nawait tools.exec_command({ cmd: "cat tools/a.md" });',
	],
	['a patch within a command', 'await tools.exec_command({ cmd: "apply_patch" });'],
] as const)('trusts the records of a script: %s', ([, script]) => {
	expect.assertions(1);

	expect(isRecorded(script)).toBe(true);
});

test.for([
	[
		'a tool without a record',
		'await tools.exec_command({ cmd }); await tools.write_stdin({ chars });',
	],
	['a tool whose name starts like a recorded one', 'await tools.exec_command_stream({ cmd });'],
	['a computed name', 'await tools[name]({ chars });'],
	['an alias', 'const all = tools; await all.write_stdin({ chars });'],
	['a destructured tool', 'const { write_stdin } = tools; await write_stdin({ chars });'],
	['an escaped name', String.raw`await \u0074ools.write_stdin({ chars });`],
	['a script that does not parse', 'await tools.exec_command({ cmd }'],
] as const)('reads the text of a script itself: %s', ([, script]) => {
	expect.assertions(1);

	expect(isRecorded(script)).toBe(false);
});
