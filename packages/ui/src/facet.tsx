import type { JSX } from '@solidjs/web';

/** The first cell of a facet: its name, which spans every row of the facet. */
export function FacetCell({ span, children }: { span: number; children: JSX.Element }) {
	return (
		<th class="pr-4 text-left align-middle font-medium" rowspan={span} scope="rowgroup">
			{children}
		</th>
	);
}

/** A row of a facet; a line separates it from the row above. A line also separates the facet itself from the one above. */
export const FACET_ROW = 'h-7.5 border-t border-border/50 first:border-border';
