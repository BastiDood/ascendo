import type { JSX } from '@solidjs/web';
import { cn } from 'tailwind-variants';

type Role = 'target' | 'canary';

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
		<span class="inline-flex items-center gap-1.5">
			<span
				aria-hidden="true"
				class={cn(iconOf(role), 'size-[1em] max-h-lh shrink-0 opacity-70')}
			/>
			{children}
		</span>
	);
}

/** The icon of a role: a crosshair for a target and a bird for a canary. */
function iconOf(role: Role) {
	switch (role) {
		case 'target':
			return 'icon-[lucide--crosshair]';
		case 'canary':
			return 'icon-[lucide--bird]';
	}
}
