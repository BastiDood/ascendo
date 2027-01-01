# Scheduler

The Scheduler requests the minimum for every Case of a Role together. Available slots can serve these Attempts concurrently. After the minimum, an undecided Role advances one complete Attempt at a time. Choosing extra Runs for a suspected failure would introduce Selective Confirmation. Estimating a batch size from a few early Runs can waste the rest of the batch after a decisive result.

`lite` can decide after one Attempt and stops by the third. A large Role can have decisive evidence after one Attempt even though one miss then gives its Case a failure rate of 100%. `full` therefore waits for three complete Attempts before its first decision. Discovery rejects a `maxRuns` below three so the Scheduler never needs to exceed the configured limit. The minimum applies to each Role. It never forces an unnecessary Baseline.

A later `full` counts the Attempts from `lite` toward its minimum. It evaluates the accumulated evidence at its own first decision point. A gain on the first Attempt can disappear by the third. Freezing the earlier Verdict would let the reported gain ignore the very Runs that test its repeatability.

## When a Baseline Is Necessary

Targets need both Conditions. For a perfect Canary, even a perfect Baseline cannot show a loss. The Plugin Condition can therefore run alone unless a requirement needs a Baseline. A requested Baseline contributes to the Verdict even when the Plugin earns full credit. Waiting for it can save the next Attempt. The Enforcement Policy itself runs after execution.

A possible loss of Canary credit prompts a check at each requested depth. A comparison at one depth does not commit the next Attempt to another Baseline. If `SUSTAINED` holds even against perfect optional Baselines, the Role needs no catch-up. Otherwise every missing Canary Baseline catches up through the current Attempt even at the limit. The next decision uses all of these Runs. Checking an earlier depth again could discard the loss that prompted the comparison.

## Independence from Completion Order

Waiting for every Plugin Run can leave slots idle. To test whether catch-up is already necessary, give pending Plugin Runs full credit and pending requested Baselines zero. A later completion can only weaken the case for `SUSTAINED` or strengthen the case for `REGRESSED`. Once this best outcome fails against perfect optional Baselines, catch-up can start immediately. Otherwise wait for the requested Runs. A projection never awards a Verdict or advances the Role.

Never withdraw a requested Run even if reuse changes which Attempt serves it. A busy Conversation picks up additions when it finishes. No Role speculates past its next decision. Different completion orders therefore request the same work from the same Store.

Roles with separate Conversations advance independently. When the Roles share a Conversation, a new request for one can replace an earlier Attempt of the other. Acting on its old score while the replacement runs would make the next request depend on which Conversation finished first. Hide the scores of a busy Conversation. Let catch-up start as soon as it is unavoidable. Wait for both Roles to finish their current requests before increasing either depth. A Vote that interrupts one Condition says nothing about the progress of the other. Once Targets reach the limit, their separate Conversations can no longer cause another request. Canaries can advance while those Conversations finish.

A decided Role can still supply a prerequisite message to the other Role. That dependency requires the Blocking Graders alone. It does not add a Run to the decided Role.

A stop can leave a busy Conversation unable to accept a request for the other Role. The Conversation accounts for every Run that it accepted. The Scheduler marks only the remaining requested Runs as interrupted. Otherwise a missing Baseline could look deliberately skipped or a shorter series could hide the loss that triggered catch-up.
