import { configDefaults, defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		include: ['**/*.test.ts'],
		exclude: [...configDefaults.exclude, '.claude/worktrees/**', '.scratchpad/**'],
		isolate: false,
		passWithNoTests: true,
		pool: 'threads',
		experimental: { viteModuleRunner: false },
		execArgv: ['--experimental-vfs', '--experimental-import-text'],
	},
});
