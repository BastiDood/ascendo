import { join } from 'node:path';

import { expect, test } from 'vitest';

import { checkTempParent } from './temporary.ts';

test('rejects the project itself and its descendants but accepts a sibling with the same prefix', () => {
	expect.assertions(3);
	expect(() => checkTempParent('project', 'project')).toThrow('inside the project');
	expect(() => checkTempParent('project', join('project', '.ascendo', 'local'))).toThrow(
		'inside the project',
	);
	expect(() => checkTempParent('project', 'project-temp')).not.toThrow();
});
