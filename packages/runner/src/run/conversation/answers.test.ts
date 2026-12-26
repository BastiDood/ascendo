import { expect, test } from 'vitest';

import { Answers } from './answers.ts';

test('a question is asked once and its answer becomes known when it arrives', async () => {
	expect.assertions(4);

	const answers = new Answers(({ length }: string) => length);
	const gate = Promise.withResolvers<string>();
	let asked = 0;
	const both = Promise.all([answers.ask('a', find), answers.ask('a', find)]);
	expect(answers.known.has('a')).toBe(false);

	gate.resolve('yes');
	await expect(both).resolves.toStrictEqual(['yes', 'yes']);
	expect(asked).toBe(1);
	expect(answers.known.get('a')).toBe(3);

	async function find() {
		++asked;
		return await gate.promise;
	}
});
