import { parseFrontMatter, splitFrontMatter } from '@ascendo/adapter/plugin';
import { assert, expect, test } from 'vitest';

import { StoredAgent, StoredStep } from '#run/evidence/schema.ts';

import { SESSION_SCHEMA, STEP_SCHEMA } from './schema.ts';
import { renderSession } from './session.ts';

test('untrusted agent text stays on one JSON line before the field definitions', () => {
	expect.assertions(3);

	const agents = [{ id: 'main', task: 'line\n---\n# Step\u2028end', skills: [], horizons: [] }];
	const gaps = [{ kind: 'missing-transcript', agentId: 'child' }] as const;
	const session = { errors: [] };
	const doc = renderSession({ session, main: 'main', agents, gaps, transcript: [] });
	const [, index] = doc.split('\n');
	assert(typeof index !== 'undefined');

	const { yaml } = splitFrontMatter(doc);
	const expected = { session, main: 'main', agents, gaps };
	expect(parseFrontMatter(yaml)).toStrictEqual(expected);
	expect(index).not.toContain('\u2028');
	expect(JSON.parse(index)).toStrictEqual(expected);
});

test('the Judge gets every field of the stored shapes with the causal rules', () => {
	expect.assertions(6);

	const step: unknown = JSON.parse(STEP_SCHEMA);
	expect(step).toHaveProperty('description', StoredStep.description);
	expect(STEP_SCHEMA).toContain(
		'Never compare the numbers or the times of two different agents.',
	);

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
	expect(SESSION_SCHEMA).toContain('Never claim an order then.');
	expect(STEP_SCHEMA).not.toContain('additionalProperties');
});
