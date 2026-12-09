import type { Verdict } from '@ascendo/core';
import { TONE } from '@ascendo/ui/format.ts';
import { cn } from 'cn';

/** The badge, the emphasized badge, and the fill of each verdict; the fill takes the color of the badge. */
export const VERDICT_TONE = {
	IMPROVED: { badge: TONE.positive, mark: cn(TONE.positive, 'verdict'), fill: 'bg-gain' },
	SUSTAINED: { badge: TONE.info, mark: cn(TONE.info, 'verdict'), fill: 'bg-info' },
	REGRESSED: { badge: TONE.negative, mark: cn(TONE.negative, 'verdict'), fill: 'bg-loss' },
	INCONCLUSIVE: {
		badge: TONE.caution,
		mark: cn(TONE.caution, 'verdict'),
		fill: 'bg-caution',
	},
} satisfies Record<Verdict, { badge: string; mark: string; fill: string }>;
