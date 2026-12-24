import { join } from 'node:path';

import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { codex } from '#index.ts';

import { isolation, permissionProfile, threadOptions } from './index.ts';

type HostCase = [label: string, hosts: string[] | null, domains: JsonObject];

describe(permissionProfile, () => {
	test('lets only an agent write to the workspace and read the installed plugins', () => {
		expect.assertions(2);

		expect(permissionProfile([])).toStrictEqual({
			default_permissions: 'ascendo',
			permissions: {
				ascendo: {
					filesystem: {
						':minimal': 'read',
						':workspace_roots': 'read',
						':tmpdir': 'write',
					},
				},
			},
		});
		expect(permissionProfile(['state'], { allowedDomains: [] })).toStrictEqual({
			default_permissions: 'ascendo',
			permissions: {
				ascendo: {
					filesystem: {
						':minimal': 'read',
						':workspace_roots': 'write',
						':tmpdir': 'write',
						[join('state', 'plugins', 'cache', 'ascendo')]: 'read',
					},
				},
			},
		});
	});

	test.for([
		['every public host', null, { '*': 'allow' }],
		['only the listed hosts', ['example.org'], { 'example.org': 'allow' }],
	] satisfies HostCase[])('allows %s', ([, allowedDomains, domains]) => {
		expect.assertions(2);

		expect(permissionProfile([], { allowedDomains })).toMatchObject({
			permissions: {
				ascendo: { network: { enabled: true, allow_upstream_proxy: false, domains } },
			},
		});
		expect(isolation({ allowedDomains }, [])).toMatchObject({
			features: { network_proxy: true },
		});
	});
});

describe(codex, () => {
	test('supplies independent Agent and Vote defaults without options', () => {
		expect.assertions(3);
		const { settings, voting } = codex();
		expect(settings).toStrictEqual({ model: 'gpt-6.1-terra', effort: 'medium' });
		expect(voting.settings).toStrictEqual({ model: 'gpt-6-luna', effort: 'low' });
		expect(voting.defaults).toStrictEqual({ model: 'gpt-6-luna', effort: 'low' });
	});

	test('applies explicit options to the Agent and selected Judge', () => {
		expect.assertions(3);
		const options = { model: 'gpt-6.2-sol', effort: 'high' } as const;
		const { settings, voting } = codex({ ...options, viewImage: false, allowedDomains: null });
		expect(settings).toStrictEqual({ ...options, viewImage: false, allowedDomains: null });
		expect(voting.settings).toStrictEqual(options);
		expect(voting.defaults).toStrictEqual({ model: 'gpt-6-luna', effort: 'low' });
	});

	test('normalizes shell hosts for the Agent only', () => {
		expect.assertions(3);
		const harness = codex({ allowedDomains: ['EXAMPLE.ORG', 'a.example.org', 'example.org'] });
		expect(harness.settings.allowedDomains).toStrictEqual(['a.example.org', 'example.org']);
		expect(() => harness.voting.overrides.parse({ allowedDomains: [] })).toThrow(
			'allowedDomains',
		);
		expect(() => harness.overrides.parse({ allowedDomains: ['https://example.org'] })).toThrow(
			'allowedDomains',
		);
	});

	test('keeps hosted search independent of approvals and network access', () => {
		expect.assertions(4);

		const { settings, voting } = codex({ model: 'm', webSearchMode: 'live', shellTool: false });
		expect(threadOptions(settings, 'work', settings.webSearchMode)).toMatchObject({
			webSearchMode: 'live',
			approvalPolicy: 'never',
		});
		expect(threadOptions(voting.settings, 'work')).toMatchObject({
			webSearchMode: 'disabled',
		});
		expect(voting.settings).toStrictEqual({ model: 'm', effort: 'low' });
		expect(() => voting.overrides.parse({ webSearchMode: 'live' })).toThrow('webSearchMode');
	});

	test('disables search by default and on explicit request', () => {
		expect.assertions(3);

		const { settings } = codex({ model: 'm', webSearchMode: 'indexed' });
		const initial = threadOptions(settings, 'work');
		const configured = threadOptions(settings, 'work', settings.webSearchMode);
		const overridden = threadOptions(settings, 'work', 'disabled');
		expect(initial).toMatchObject({ webSearchMode: 'disabled' });
		expect(configured).toMatchObject({ webSearchMode: 'indexed' });
		expect(overridden).toMatchObject({ webSearchMode: 'disabled' });
	});

	test('applies individual switches without losing skill descriptions or changing vote defaults', () => {
		expect.assertions(3);

		expect(
			isolation({ shellTool: false, viewImage: false, updatePlan: true }, []),
		).toMatchObject({
			features: { omit_skill_descriptions: false, shell_tool: false, view_image: false },
			tools: { update_plan: { enabled: true } },
		});
		const vote = isolation({}, []);
		expect(vote.features).toStrictEqual({ omit_skill_descriptions: false });
		expect(vote).not.toHaveProperty('tools');
	});

	test('rejects Claude Code lists and unsupported web settings', () => {
		expect.assertions(3);

		const harness = codex({ model: 'm' });
		expect(() => harness.overrides.parse({ tools: ['WebFetch'] })).toThrow('tools');
		expect(() => harness.overrides.parse({ webSearchMode: 'enabled' })).toThrow(
			'webSearchMode',
		);
		expect(() => harness.overrides.parse({ networkAccessEnabled: true })).toThrow(
			'networkAccessEnabled',
		);
	});
});
