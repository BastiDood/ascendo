import { cn } from 'tailwind-variants';

import { TONE } from './tone.ts';

/** The badge, the emphasized badge, and the fill of each verdict. The fill takes the color of the badge. */
export const VERDICT_TONE = {
	IMPROVED: { badge: TONE.positive, mark: cn(TONE.positive, 'verdict'), fill: 'bg-gain' },
	SUSTAINED: { badge: TONE.info, mark: cn(TONE.info, 'verdict'), fill: 'bg-info' },
	REGRESSED: { badge: TONE.negative, mark: cn(TONE.negative, 'verdict'), fill: 'bg-loss' },
	INCONCLUSIVE: {
		badge: TONE.caution,
		mark: cn(TONE.caution, 'verdict'),
		fill: 'bg-caution',
	},
};
