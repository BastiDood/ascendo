import { expect, test } from 'vitest';

import { StoredAgent, StoredStep } from '#evidence/index.ts';

import { REFERENCE } from './index.ts';
import { SESSION_SCHEMA, STEP_SCHEMA } from './schema.ts';

test('each schema follows the path of the file it describes', () => {
	expect.assertions(4);
	const [, index, step] = REFERENCE.split('\n## ');
	expect(index).toContain('`./+index.json`');
	expect(index).toContain(SESSION_SCHEMA);
	expect(step).toContain('`./+transcript.jsonl`');
	expect(step).toContain(STEP_SCHEMA);
});

test('the reference describes the stored fields for steps and agents', () => {
	expect.assertions(4);

	const step: unknown = JSON.parse(STEP_SCHEMA);
	expect(step).toHaveProperty('description', StoredStep.description);

	const times = [
		'queuedAt',
		'receivedAt',
		'writtenAt',
		'requestedAt',
		'startedAt',
		'endedAt',
		'returnedAt',
	];
	expect(times.filter(time => !STEP_SCHEMA.includes(`"${time}"`))).toStrictEqual([]);

	const lost = Object.keys(StoredAgent.shape).filter(
		field => !SESSION_SCHEMA.includes(`"${field}"`),
	);
	expect(lost).toStrictEqual([]);
	expect(STEP_SCHEMA).not.toContain('additionalProperties');
});
