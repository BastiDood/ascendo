import type { JSX } from '@solidjs/web';
import { tv } from 'tailwind-variants';

type Role = keyof typeof roleIcon.variants.role;
const roleIcon = tv({
	base: 'size-[1em] max-h-lh opacity-70',
	variants: {
		role: {
			target: 'icon-[lucide--crosshair]',
			canary: 'icon-[lucide--bird]',
		},
	},
});

interface RoleProps {
	readonly role: Role;
	/** The name of the role, such as `Target` or `Canaries`. */
	readonly children: JSX.Element;
}

/** A role as a tag. A muted fill keeps it apart from the tinted verdict badges. */
export function RoleTag({ role, children }: RoleProps) {
	return (
		<span class="inline-flex rounded-sm bg-muted px-1.5 py-0.5 text-xs leading-none font-medium whitespace-nowrap text-muted-foreground">
			<RoleLabel role={role}>{children}</RoleLabel>
		</span>
	);
}

/** The name of a role after its icon. The icon scales with the text. */
export function RoleLabel({ role, children }: RoleProps) {
	return (
		<span class="inline-flex items-center gap-1.5 *:shrink-0">
			<span aria-hidden="true" class={roleIcon({ role })} />
			{children}
		</span>
	);
}
