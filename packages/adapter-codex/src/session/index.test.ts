import { join } from 'node:path';

import type { JsonObject } from 'type-fest';
import { describe, expect, test } from 'vitest';

import { codex } from '#index.ts';

import { isolation, permissionProfile, sessionSettings, threadOptions } from './index.ts';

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
		expect(isolation([], { allowedDomains })).toMatchObject({
			features: { network_proxy: true },
		});
	});
});

describe('built-ins of Codex', () => {
	test('allows online access at the Suite or Case level', () => {
		expect.assertions(4);
		const harness = codex({ model: 'm', allowedDomains: null });
		expect(sessionSettings(harness, {})).toMatchObject({ allowedDomains: null });
		expect(sessionSettings(harness, { allowedDomains: [] })).toMatchObject({
			allowedDomains: [],
		});
		const offline = codex({ model: 'm' });
		expect(sessionSettings(offline, { allowedDomains: null })).toMatchObject({
			allowedDomains: null,
		});
		expect(() => harness.voting.overrides.parse({ allowedDomains: null })).toThrow(
			'allowedDomains',
		);
	});

	test('replaces shell hosts independently of Votes', () => {
		expect.assertions(6);
		const harness = codex({ model: 'm', allowedDomains: ['registry.npmjs.org'] });
		const { allowedDomains: inherited } = sessionSettings(harness, {});
		const { allowedDomains: replaced } = sessionSettings(
			harness,
			harness.overrides.parse({ allowedDomains: ['EXAMPLE.ORG'] }),
		);
		const { allowedDomains: offline } = sessionSettings(harness, { allowedDomains: [] });
		expect(inherited).toStrictEqual(['registry.npmjs.org']);
		expect(replaced).toStrictEqual(['example.org']);
		expect(offline).toStrictEqual([]);
		expect(harness.voting.settings).toStrictEqual({ model: 'm' });
		expect(() => harness.voting.overrides.parse({ allowedDomains: [] })).toThrow(
			'allowedDomains',
		);
		expect(() => harness.overrides.parse({ allowedDomains: ['https://example.org'] })).toThrow(
			'allowedDomains',
		);
	});

	test('keeps hosted search independent of approvals and network access', () => {
		expect.assertions(4);

		const harness = codex({ model: 'm', webSearchMode: 'cached', shellTool: false });
		const settings = sessionSettings(harness, { webSearchMode: 'live' });
		expect(threadOptions(settings, 'work', 'workspace-write')).toMatchObject({
			webSearchMode: 'live',
			approvalPolicy: 'never',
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
		expect(() => harness.overrides.parse({ tools: ['WebFetch'] })).toThrow('tools');
		expect(() => harness.overrides.parse({ webSearchMode: 'enabled' })).toThrow(
			'webSearchMode',
		);
		expect(() => harness.overrides.parse({ networkAccessEnabled: true })).toThrow(
			'networkAccessEnabled',
		);
	});
});
