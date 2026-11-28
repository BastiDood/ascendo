/** A `target` is a case that the plugin should make pass; a `canary` is a case that already passes without it. */
export const ROLES = ['target', 'canary'] as const;

export type Role = (typeof ROLES)[number];
