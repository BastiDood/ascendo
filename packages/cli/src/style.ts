import { stderr, stdout } from 'node:process';
import { styleText } from 'node:util';

import type { Paint } from '@ascendo/reporter-ansi';

// `styleText` checks the stream. Piped output and `NO_COLOR` therefore get plain text.
export const paint = ((format, text) =>
	styleText(format, text, { stream: stdout })) satisfies Paint;

export const paintError = ((format, text) =>
	styleText(format, text, { stream: stderr })) satisfies Paint;
