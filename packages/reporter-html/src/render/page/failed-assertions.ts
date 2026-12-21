import type { Report } from '@ascendo/reporter';

/** Keep all Votes of a failed Judge. Omit empty Conditions and the section when all checks pass. */
export function failedAssertions(rows?: Report['turnAssertions']) {
	if (typeof rows === 'undefined') return;

	const failures: NonNullable<Report['turnAssertions']> = [];
	for (const row of rows) {
		const checks = row.checks.filter(({ result }) => result !== 'PASS');
		if (checks.length > 0) failures.push({ ...row, checks });
	}

	if (failures.length > 0) return failures;
}
