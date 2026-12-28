import { expect, test } from 'vitest';
import { z } from 'zod';

import { dictionary } from './dictionary.ts';

test('finds a key with the name of an inherited property only when the object has it', () => {
	expect.assertions(2);

	const counts = dictionary(z.number()).parse({ constructor: 1 });
	expect(counts.get('constructor')).toBe(1);
	expect(counts.get('toString')).toBeUndefined();
});
