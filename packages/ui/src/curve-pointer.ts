import {
	flip,
	offset,
	shift,
	useClientPoint,
	useFloating,
	useHover,
	useInteractions,
	type UseInteractionsReturn,
} from 'solid-floating-ui';
import { createSignal, type Accessor, type Setter } from 'solid-js';

export interface CurvePointer {
	readonly setBoundary?: Setter<HTMLDivElement | undefined>;
	readonly setCard?: Setter<HTMLSpanElement | null>;
	readonly setReference?: (element: SVGRectElement) => void;
	readonly interactions?: UseInteractionsReturn;
	readonly transform?: Accessor<string>;
}

/** Keep the card mounted for keyboard focus. Track its position only during hover. */
export function useCurvePointer(): CurvePointer {
	const [open, setOpen] = createSignal(false);
	const [boundary, setBoundary] = createSignal<HTMLDivElement>();
	const [card, setCard] = createSignal<HTMLSpanElement | null>(null);
	const floating = useFloating({
		get open() {
			return open();
		},
		onOpenChange(value) {
			setOpen(value);
		},
		elements: {
			get floating() {
				return open() ? card() : null;
			},
		},
		get middleware() {
			const bounds = boundary();
			return typeof bounds === 'undefined'
				? []
				: [
						offset(10),
						flip({
							boundary: bounds,
							crossAxis: false,
							fallbackAxisSideDirection: 'end',
						}),
						shift({ boundary: bounds, crossAxis: true }),
					];
		},
	});
	const interactions = useInteractions([
		useHover(floating.context),
		useClientPoint(floating.context),
	]);
	return { setBoundary, setCard, setReference, interactions, transform };

	function setReference(element: SVGRectElement) {
		floating.refs.setReference(element);
	}

	function transform() {
		return open() && floating.isPositioned ? (floating.floatingStyles.transform ?? '') : '';
	}
}
