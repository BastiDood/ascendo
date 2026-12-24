import type { ToolStep } from '@ascendo/core';
import { expect, test } from 'vitest';

import { StoredAgent, StoredStep } from '#run/evidence/schema.ts';

import { SESSION_SCHEMA, STEP_SCHEMA } from './schema.ts';
import { indexSession } from './session.ts';

const CUT = {
	order: { start: 3, end: 4 },
	agentId: 'main',
	type: 'tool',
	id: 'log',
	name: 'CommandExecution',
	truncated: true,
} satisfies ToolStep;

test('the index names each agent without its steps and each cut output', () => {
	expect.assertions(1);

	const agents = [{ id: 'main', skills: [], horizons: [{ order: 2, agents: { child: 1 } }] }];
	const gaps = [{ kind: 'missing-transcript', agentId: 'child' }] as const;
	const session = {
		session: { errors: [] },
		main: 'main',
		transcript: [CUT],
		agents,
		gaps,
	};
	const databases = {
		available: true,
		value: {
			library: {
				snapshot: '+databases/0/+snapshot.sqlite',
				schema: { available: true, value: '+databases/0/+schema.sql' },
			},
		},
	} as const;

	expect(indexSession(session, databases)).toMatchObject({
		current: { session: { errors: [] }, main: 'main', agents, gaps, truncated: [3] },
		ancestors: { available: false },
		databases,
	});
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
