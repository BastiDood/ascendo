/** The largest allowed share of Plugin Runs that fail a Grader. */
export interface FailureRate {
	readonly failures: number;
	readonly per: number;
}

/** A pass rate or a signed Change in pass rate. */
export interface PassRate {
	readonly passes: number;
	readonly per: number;
}

/** The share of planned Plugin Runs that establish a pass or a failure. */
export interface ResolutionRate {
	readonly resolved: number;
	readonly per: number;
}

interface Resolution {
	/** Independent of the pass or failure rate. */
	readonly minResolutionRate?: ResolutionRate | null;
}

interface RequirePasses extends Resolution {
	readonly minPassRate?: PassRate | null;
	readonly maxFailureRate?: never;
}

interface LimitFailures extends Resolution {
	readonly maxFailureRate?: FailureRate | null;
	readonly minPassRate?: never;
}

/** Omission inherits a requirement. An explicit null clears it. */
export interface GraderEnforcement {
	/** Either spelling replaces or clears the same inherited requirement. */
	readonly plugin?: RequirePasses | LimitFailures;
	readonly baseline?: {
		/** The smallest allowed Plugin pass rate minus Baseline pass rate. */
		readonly minPassRateChange?: PassRate | null;
	};
	readonly pin?: {
		/** The largest allowed Drop in Plugin pass rate from the Pin. */
		readonly maxPassRateDrop?: PassRate | null;
		/** The largest allowed Drop in Plugin Effect from the Pin. */
		readonly maxEffectDrop?: PassRate | null;
	};
}
