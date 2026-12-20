import { conditionLabel } from '@ascendo/reporter';

/** What the means of a comparison with the baseline show: the baseline first, then the plugin. */
export const COMPARED = `${conditionLabel('baseline')} → ${conditionLabel('plugin')}`;

export const PINNED_TO_CURRENT = 'Pinned \u2192 Current';
