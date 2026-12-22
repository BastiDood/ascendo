import { join } from 'node:path';

import { expect, test } from 'vitest';

import { checkOwner, checkTempParent } from './temporary.ts';

test('rejects the project itself and its descendants but accepts a sibling with the same prefix', () => {
	expect.assertions(3);
	expect(() => checkTempParent('project', 'project')).toThrow('inside the project');
	expect(() => checkTempParent('project', join('project', '.ascendo', '+local'))).toThrow(
		'inside the project',
	);
	expect(() => checkTempParent('project', 'project-temp')).not.toThrow();
});

test('accepts only a directory that no other user can write', () => {
	expect.assertions(4);
	expect(() => checkOwner('temp', { uid: 1000, mode: 0o4_0700 }, 1000)).not.toThrow();
	expect(() => checkOwner('temp', { uid: 1000, mode: 0o4_0770 }, 1000)).toThrow('Another user');
	expect(() => checkOwner('temp', { uid: 0, mode: 0o4_0700 }, 1000)).toThrow('Another user');
	expect(() => checkOwner('temp', { uid: 0, mode: 0o4_0777 })).not.toThrow();
});
