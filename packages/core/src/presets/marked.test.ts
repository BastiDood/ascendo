import { expect, test } from 'vitest';

import { textContent } from './marked.ts';

test('joins inline fragments without changing word boundaries', () => {
	expect.assertions(1);
	expect(textContent('**Hello** W*or*ld!  ~~Again~~')).toBe('Hello World!  Again');
});

test('keeps link labels and image descriptions without destinations or titles', () => {
	expect.assertions(1);
	expect(textContent('[**Read**][doc] ![*Cover*](img "title")\n\n[doc]: /guide')).toBe(
		'Read Cover',
	);
});

test('separates blocks, nested list items, and explicit line breaks', () => {
	expect.assertions(1);
	expect(textContent('# Hello\n\n> World  \n> again\n\n- [x] **one**\n  - two\n- three')).toBe(
		'Hello\nWorld\nagain\none\ntwo\nthree',
	);
});

test('preserves literal punctuation in code and escapes', () => {
	expect.assertions(1);
	expect(textContent('\\*literal\\* `*inline*`\n\n```ts\n**code**\n  next\n```')).toBe(
		'*literal* *inline*\n**code**\n  next',
	);
});

test('preserves empty table cells and separates rows', () => {
	expect.assertions(1);
	expect(textContent('A | B | C\n---|---|---\n**x** | | y')).toBe('A\tB\tC\nx\t\ty');
});

test('skips raw HTML tokens and thematic breaks', () => {
	expect.assertions(1);
	expect(textContent('Hello <b>World</b>\n\n---\n\n<!-- hidden -->')).toBe('Hello World');
});
