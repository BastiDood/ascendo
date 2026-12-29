import { getHydrationWriter, isServer } from '@solidjs/web';
import { createUniqueId, Hydration, isHydratable, type Component } from 'solid-js';

export interface Island<Props extends Record<keyof Props, unknown>> extends Component<Props> {
	readonly selector: string;
}

/** Only a static parent needs a separate hydration root. An App or an Astro island owns its children. */
export function island<Props extends Record<keyof Props, unknown>>(
	name: string,
	View: Component<Props>,
	tag: 'span' | 'div',
) {
	Root.selector = `[data-island="${name}"]`;
	return Root satisfies Island<Props>;

	function Root(props: Props) {
		if (!isServer || isHydratable()) return <View {...props} />;

		const id = `ascendo-${createUniqueId()}`;
		getHydrationWriter()?.write(id, { ...props });
		const content = (
			<Hydration id={id}>
				<View {...props} />
			</Hydration>
		);
		return tag === 'span' ? (
			<span id={id} data-island={name}>
				{content}
			</span>
		) : (
			<div id={id} data-island={name} class="contents">
				{content}
			</div>
		);
	}
}
