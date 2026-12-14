import { expect, test } from 'vitest';

import { waveNotice } from './progress.ts';

test('announces each increase in the planned total once across Roles', () => {
	expect.assertions(4);

	expect(waveNotice(0, 144)).toBeUndefined();
	expect(waveNotice(144, 288)).toBe(
		'Second Wave: added 144 Runs for precision. Planned total: 144 -> 288.',
	);
	expect(waveNotice(288, 288)).toBeUndefined();
	expect(waveNotice(288, 336)).toBe(
		'Second Wave: added 48 Runs for precision. Planned total: 288 -> 336.',
	);
});
