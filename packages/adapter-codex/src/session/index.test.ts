import { describe, expect, test } from 'vitest';

import { codex } from '#index.ts';

import { isolation, sessionSettings, threadOptions } from './index.ts';

describe('built-ins of Codex', () => {
	test('keeps hosted search independent of approvals and network access', () => {
		expect.assertions(4);

		const harness = codex({ model: 'm', webSearchMode: 'cached', shellTool: false });
		const settings = sessionSettings(harness, { webSearchMode: 'live' });
		expect(threadOptions(settings, 'work', 'workspace-write')).toMatchObject({
			webSearchMode: 'live',
			networkAccessEnabled: false,
			approvalPolicy: 'never',
			sandboxMode: 'workspace-write',
		});
		expect(threadOptions(settings, 'work', 'read-only')).toMatchObject({
			webSearchMode: 'disabled',
		});
		expect(harness.voting.settings).toStrictEqual({ model: 'm' });
		expect(() => harness.voting.overrides.parse({ webSearchMode: 'live' })).toThrow(
			'webSearchMode',
		);
	});

	test('disables search by default and on explicit request', () => {
		expect.assertions(3);

		const harness = codex({ model: 'm', webSearchMode: 'indexed' });
		const settings = sessionSettings(harness, { webSearchMode: 'disabled' });
		const initial = threadOptions({ model: 'm' }, 'work', 'workspace-write');
		const configured = threadOptions(harness.settings, 'work', 'workspace-write');
		const overridden = threadOptions(settings, 'work', 'workspace-write');
		expect(initial).toMatchObject({ webSearchMode: 'disabled' });
		expect(configured).toMatchObject({ webSearchMode: 'indexed' });
		expect(overridden).toMatchObject({ webSearchMode: 'disabled' });
	});

	test('applies individual switches without losing skill descriptions or changing vote defaults', () => {
		expect.assertions(3);

		const harness = codex({ model: 'm', shellTool: true, viewImage: false });
		const settings = sessionSettings(harness, { shellTool: false, updatePlan: true });
		expect(isolation([], settings)).toMatchObject({
			features: { omit_skill_descriptions: false, shell_tool: false, view_image: false },
			tools: { update_plan: { enabled: true } },
		});
		const vote = isolation([], {});
		expect(vote.features).toStrictEqual({ omit_skill_descriptions: false });
		expect(vote).not.toHaveProperty('tools');
	});

	test('rejects Claude Code lists and unsupported web settings', () => {
		expect.assertions(3);

		const harness = codex({ model: 'm' });
		expect(() => sessionSettings(harness, { tools: ['WebFetch'] })).toThrow('tools');
		expect(() => sessionSettings(harness, { webSearchMode: 'enabled' })).toThrow(
			'webSearchMode',
		);
		expect(() => sessionSettings(harness, { networkAccessEnabled: true })).toThrow(
			'networkAccessEnabled',
		);
	});
});
