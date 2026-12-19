/** A `target` is a case that the plugin should make pass; a `canary` is a case that already passes without it. */
export const ROLES = ['target', 'canary'] as const;

export type Role = (typeof ROLES)[number];

/** A role as a heading names it, such as `Targets`. */
export function roleTitle(role: Role) {
	const label = roleLabel(role);
	return `${label.charAt(0).toUpperCase()}${label.slice(1)}`;
}

/** The cases of a role as the CLI and the errors of the Runner name them. */
export function roleLabel(role: Role) {
	switch (role) {
		case 'target':
			return 'targets';
		case 'canary':
			return 'canaries';
	}
}
