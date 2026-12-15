import { cn } from 'tailwind-variants';

import { TONE_POSITIVE, TONE_INFO, TONE_NEGATIVE, TONE_CAUTION } from './tone.ts';

/** The badge, the emphasized badge, and the fill of each verdict. The fill takes the color of the badge. */
export const VERDICT_TONE = {
	IMPROVED: { badge: TONE_POSITIVE, mark: cn(TONE_POSITIVE, 'verdict'), fill: 'bg-gain' },
	SUSTAINED: { badge: TONE_INFO, mark: cn(TONE_INFO, 'verdict'), fill: 'bg-info' },
	REGRESSED: { badge: TONE_NEGATIVE, mark: cn(TONE_NEGATIVE, 'verdict'), fill: 'bg-loss' },
	INCONCLUSIVE: {
		badge: TONE_CAUTION,
		mark: cn(TONE_CAUTION, 'verdict'),
		fill: 'bg-caution',
	},
};
