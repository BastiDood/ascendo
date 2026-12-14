import { expect, test } from 'vitest';

import { waveNotice } from './progress.ts';

test('announces each increase in the planned total once across Roles', () => {
	expect.assertions(4);

	expect(waveNotice(0, 144)).toBeUndefined();
	expect(waveNotice(144, 288)).toBe('Second Wave: updated to 288 Runs (+144) for precision.');
	expect(waveNotice(288, 288)).toBeUndefined();
	expect(waveNotice(288, 336)).toBe('Second Wave: updated to 336 Runs (+48) for precision.');
});
