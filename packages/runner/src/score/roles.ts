import { ROLES, type Role } from '@ascendo/reporter';

/** The Cases of each Role that has one from the Targets to the Canaries. */
export function* byRole<Entry extends { readonly role: Role }>(cases: Iterable<Entry>) {
	const members = Map.groupBy(cases, ({ role }) => role);
	for (const role of ROLES) {
		const own = members.get(role);
		if (typeof own !== 'undefined') yield [role, own] as const;
	}
}
