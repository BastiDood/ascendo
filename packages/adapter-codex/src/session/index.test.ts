import { describe, expect, test } from 'vitest';

import { codex } from '#index.ts';

import {
	isolation,
	permissionProfile,
	sessionSettings,
	threadOptions,
	voteAccess,
} from './index.ts';

describe(permissionProfile, () => {
	test('allows public hosts without changing filesystem permissions', () => {
		expect.assertions(2);
		const offline = permissionProfile('state', 'private-temp', {});
		expect(permissionProfile('state', 'private-temp', { allowedDomains: [] })).toStrictEqual(
			offline,
		);
		expect(permissionProfile('state', 'private-temp', { allowedDomains: null })).toStrictEqual([
			...offline,
			'features.network_proxy=true',
			'permissions.ascendo.network={enabled=true,allow_upstream_proxy=false,domains={"*"="allow"}}',
		]);
	});

	test('keeps Vote evidence read-only and limits scratch writes to the private directory', () => {
		expect.assertions(6);
		expect(permissionProfile('state', 'private-temp', voteAccess('linux'))).toStrictEqual([
			'default_permissions="ascendo"',
			'permissions.ascendo.filesystem={":minimal"="read",":workspace_roots"="read","private-temp"="write"}',
		]);
		expect(permissionProfile('state', 'private-temp', voteAccess('win32'))).toStrictEqual([
			'default_permissions="ascendo"',
			'permissions.ascendo.filesystem={":minimal"="read",":workspace_roots"="read"}',
		]);
		const offline = permissionProfile('state', 'private-temp', {});
		expect(offline).toHaveLength(2);
		expect(offline).toContainEqual(expect.stringContaining('"private-temp"="write"'));
		expect(offline).toContainEqual(expect.stringContaining('":workspace_roots"="write"'));
		expect(
			permissionProfile('state', 'private-temp', {
				allowedDomains: ['example.org', 'example.org'],
			}),
		).toStrictEqual([
			...offline,
			'features.network_proxy=true',
			'permissions.ascendo.network={enabled=true,allow_upstream_proxy=false,domains={"example.org"="allow"}}',
		]);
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
		const { allowedDomains: replaced } = sessionSettings(harness, {
			allowedDomains: ['example.org'],
		});
		const { allowedDomains: offline } = sessionSettings(harness, { allowedDomains: [] });
		expect(inherited).toStrictEqual(['registry.npmjs.org']);
		expect(replaced).toStrictEqual(['example.org']);
		expect(offline).toStrictEqual([]);
		expect(harness.voting.settings).toStrictEqual({
			model: 'm',
			access: voteAccess(process.platform),
		});
		expect(() => harness.voting.overrides.parse({ allowedDomains: [] })).toThrow(
			'allowedDomains',
		);
		expect(() => sessionSettings(harness, { allowedDomains: ['https://example.org'] })).toThrow(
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
		expect(harness.voting.settings).toStrictEqual({
			model: 'm',
			access: voteAccess(process.platform),
		});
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
