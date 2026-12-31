import { expect, test } from 'vitest';

import { totalNotice } from './progress.ts';

test('announces each change of the planned total', () => {
	expect.assertions(4);

	expect(totalNotice(0, 144)).toBe('Planned Runs: 144');
	expect(totalNotice(144, 288)).toBe('Planned Runs: 288 (+144)');
	expect(totalNotice(288, 288)).toBeUndefined();
	expect(totalNotice(288, 285)).toBe('Planned Runs: 285 (-3)');
});
